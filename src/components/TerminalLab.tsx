import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { SquareTerminal, BookOpen, RotateCcw, FileCode2, X } from 'lucide-react';
import { freshVM, writeFile, getFile, resolvePath } from '../engine/virtualSystem';
import type { RhelVM } from '../engine/virtualSystem';
import { execLine, emptyCtx, type ExecCtx } from '../engine/commandParser';
import { vimWriteToVm } from '../utils/vimBridge';
import { RNG } from '../engine/rng';
import VimEditor from './VimEditor';

export interface TerminalLabHandle {
  getVm: () => RhelVM;
  reset: () => void;
}

export interface TerminalLine { kind: 'in' | 'out' | 'err' | 'sys'; text: string; }

export interface Props {
  setup?: (vm: RhelVM) => void;                       // applied on every fresh VM
  configFiles?: { path: string; content: string }[];  // staged into fresh VM + inspectable
  resetKey?: string | number;                         // changing this recreates the VM
  onOpenMan?: (cmd?: string) => void;
  hintBar?: React.ReactNode;
}

const WELCOME: TerminalLine[] = [
  { kind: 'sys', text: 'Red Hat Enterprise Linux 10.0 (Cowl) — RHCSA Forge simulator' },
  { kind: 'sys', text: 'Kernel 6.12.0-0.el10.x86_64 on x86_64 — type help for built-ins' },
];

const PROMPT_W = (user: string, cwd: string) => {
  let short = cwd;
  if (cwd === '/root') short = '~';
  else if (cwd.startsWith('/root/')) short = '~' + cwd.slice('/root'.length);
  else if (cwd === '/') short = '/';
  else short = cwd.split('/').pop() || '/';
  return `[${user}@node1 ${short}]# `;
};

const COMMON_CMDS = [
  'systemctl', 'journalctl', 'firewall-cmd', 'dnf', 'rpm', 'nmcli', 'hostnamectl', 'timedatectl',
  'useradd', 'usermod', 'userdel', 'groupadd', 'chage', 'visudo', 'passwd', 'chmod', 'chown', 'chgrp',
  'umask', 'getfacl', 'setfacl', 'ls', 'cp', 'mv', 'rm', 'mkdir', 'touch', 'cat', 'echo', 'grep',
  'find', 'head', 'tail', 'wc', 'sort', 'uniq', 'cut', 'diff', 'sed', 'tar', 'gzip', 'bzip2', 'xz',
  'ln', 'ps', 'top', 'pgrep', 'kill', 'killall', 'pkill', 'nice', 'renice', 'tuned-adm', 'at', 'atq',
  'atrm', 'crontab', 'chronyc', 'lsblk', 'blkid', 'parted', 'udevadm', 'mkfs.xfs', 'mkfs.ext4',
  'mkfs.vfat', 'mkswap', 'swapon', 'swapoff', 'mount', 'umount', 'findmnt', 'df', 'du', 'stat',
  'pvcreate', 'vgcreate', 'vgextend', 'lvcreate', 'lvextend', 'lvremove', 'vgremove', 'pvremove',
  'lvs', 'vgs', 'pvs', 'xfs_growfs', 'resize2fs', 'getenforce', 'setenforce', 'sestatus', 'getsebool',
  'setsebool', 'semanage', 'restorecon', 'chcon', 'grubby', 'ssh-keygen', 'ssh-copy-id', 'scp',
  'rsync', 'man', 'history', 'clear', 'vim', 'vi', 'nano', 'showmount', 'exportfs', 'autofs', 'tuned-adm',
];

function buildCandidates(vm: RhelVM): string[] {
  const paths = Object.keys(vm.files);
  const wellKnown = ['/etc/fstab', '/etc/hostname', '/etc/hosts', '/etc/selinux/config', '/etc/ssh/sshd_config',
    '/etc/httpd/conf/httpd.conf', '/etc/systemd/journald.conf', '/etc/chrony.conf', '/etc/auto.master',
    '/etc/systemd/system/', '/etc/NetworkManager/system-connections/', '/etc/sudoers.d/', '/etc/yum.repos.d/'];
  return [...new Set([...paths, ...wellKnown, ...COMMON_CMDS])];
}

function completeToken(input: string, candidates: string[]): { text: string; replaced: boolean } {
  const parts = input.split(' ');
  const last = parts[parts.length - 1] ?? '';
  if (!last) return { text: input, replaced: false };
  const hits = candidates.filter(c => c.startsWith(last));
  if (hits.length === 1) {
    parts[parts.length - 1] = hits[0];
    return { text: parts.join(' ') + (hits[0].endsWith('/') ? '' : ' '), replaced: true };
  }
  if (hits.length > 1) {
    // extend to the longest common prefix
    let prefix = hits[0];
    for (const h of hits) { while (!h.startsWith(prefix)) prefix = prefix.slice(0, -1); }
    if (prefix.length > last.length) { parts[parts.length - 1] = prefix; return { text: parts.join(' '), replaced: true }; }
  }
  return { text: input, replaced: false };
}

const TerminalLab = forwardRef<TerminalLabHandle, Props>(function TerminalLab({ setup, configFiles, resetKey, onOpenMan, hintBar }, ref) {
  const buildVm = () => {
    const v = freshVM(new RNG(Math.floor(Math.random() * 2 ** 31)));
    try {
      setup?.(v);
      for (const f of configFiles ?? []) {
        v.files[f.path] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: f.content };
      }
    } catch (e) { console.error('lab setup failed', e); }
    return v;
  };

  const [vm, setVm] = useState<RhelVM>(buildVm);
  const vmRef = useRef(vm);
  const ctxRef = useRef<ExecCtx>(emptyCtx('root'));
  const histRef = useRef<string[]>([]);
  const histIdxRef = useRef(-1);
  const candidates = useMemo(() => buildCandidates(vm), [vm]);

  const [lines, setLines] = useState<TerminalLine[]>(WELCOME);
  const [input, setInput] = useState('');
  const [vimPath, setVimPath] = useState<string | null>(null);
  const [vimContent, setVimContent] = useState('');
  const [vimReadOnly, setVimReadOnly] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // recreate the VM whenever the resetKey changes (new lab task, new drill task…)
  useEffect(() => {
    const v = buildVm();
    vmRef.current = v;
    setVm(v);
    ctxRef.current = emptyCtx('root');
    histRef.current = [];
    histIdxRef.current = -1;
    setLines(WELCOME);
    setInput('');
    setVimPath(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useImperativeHandle(ref, () => ({
    getVm: () => vmRef.current,
    reset: () => {
      const v = buildVm();
      vmRef.current = v;
      setVm(v);
      ctxRef.current = emptyCtx('root');
      setLines([{ kind: 'sys', text: '(fresh lab state created)' }]);
      setEditor(null);
    },
  }));

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines, vimPath]);

  const prompt = PROMPT_W(ctxRef.current.user, ctxRef.current.cwd);

  function push(l: TerminalLine[]) { setLines(prev => [...prev, ...l]); }

  function setEditor(next: { path: string; content: string; readOnly: boolean } | null) {
    setVimPath(next?.path ?? null);
    setVimContent(next?.content ?? '');
    setVimReadOnly(next?.readOnly ?? false);
    if (!next) requestAnimationFrame(() => inputRef.current?.focus());
  }

  function runCommand(raw: string) {
    const line = raw.trim();
    push([{ kind: 'in', text: `${prompt}${line}` }]);
    if (!line) return;
    histRef.current.push(line);
    histIdxRef.current = -1;
    if (line === 'help') {
      push([{ kind: 'sys', text: 'Built-ins: man <cmd>, clear, history — ~70 real RHEL 10 commands simulated. Tab = completion, ↑/↓ = history.' }]);
      setInput('');
      return;
    }
    const result = execLine(vmRef.current, line, ctxRef.current);
    const out = result.stdout.map(t => ({ kind: 'out' as const, text: t }));
    const err = result.stderr.map(t => ({ kind: 'err' as const, text: t }));
    push([...out, ...err]);
    if (result.cleared) setLines([]);
    if (result.editor) {
      const path = result.editor;
      const f = getFile(vmRef.current, path);
      setEditor({ path, content: f?.content ?? '', readOnly: false });
      push([{ kind: 'sys', text: `── opening real Vim (NORMAL mode first). :wq to save & quit ──` }]);
      setInput('');
      return;
    }
    if (result.rebooted) {
      push([{ kind: 'sys', text: 'Rebooting system… (in quizzes the grader reboots on "Submit & Reboot Verify")' }]);
    }
    setInput('');
  }

  function onVimWrite(path: string, content: string) {
    vimWriteToVm(vmRef.current, path, content);
    push([{ kind: 'sys', text: `── wrote ${path} (${content.split('\n').length} lines) — back at the bash prompt ──` }]);
    setEditor(null);
  }

  function onVimClose(forced: boolean) {
    push([{ kind: 'sys', text: forced ? '── vim closed without saving (:q!) ──' : '── vim closed ──' }]);
    setEditor(null);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (vimPath) return; // vim has the keyboard
    if (e.key === 'Enter') { e.preventDefault(); runCommand(input); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const c = completeToken(input, candidates);
      if (c.replaced) setInput(c.text);
      else {
        // no unique match — list options
        const last = input.split(' ').pop() ?? '';
        const hits = candidates.filter(x => x.startsWith(last)).slice(0, 12);
        if (hits.length) push([{ kind: 'sys', text: hits.join('   ') }]);
      }
    }
    else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const h = histRef.current;
      if (!h.length) return;
      histIdxRef.current = histIdxRef.current < 0 ? h.length - 1 : Math.max(0, histIdxRef.current - 1);
      setInput(h[histIdxRef.current]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const h = histRef.current;
      if (histIdxRef.current < 0) return;
      histIdxRef.current++;
      if (histIdxRef.current >= h.length) { histIdxRef.current = -1; setInput(''); }
      else setInput(h[histIdxRef.current]);
    } else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); setLines([]); }
    else if (e.key === 'c' && e.ctrlKey) { e.preventDefault(); push([{ kind: 'in', text: `${prompt}${input}^C` }]); setInput(''); }
  }

  function inspectFile(p: string) {
    const f = getFile(vmRef.current, resolvePath(vmRef.current, p, ctxRef.current.cwd));
    setEditor({ path: p, content: f?.content ?? '(file not found)', readOnly: true });
  }

  return (
    <div className="h-full flex flex-col term-surface overflow-hidden">
      {/* toolbar */}
      <div className="flex items-center gap-2 px-3 py-1.5 term-chrome border-b text-xs shrink-0">
        <SquareTerminal size={14} className="text-[#58cc02] shrink-0" />
        <span className="font-mono text-[#718d9b] truncate">rhel10-sim — {ctxRef.current.user}@{vmRef.current.hostname}</span>
        <div className="flex-1" />
        {!!(configFiles?.length) && (
          <div className="flex items-center gap-1 shrink-0">
            <FileCode2 size={12} className="text-[#1cb0f6]" />
            {configFiles.map(f => (
              <button key={f.path} onClick={() => inspectFile(f.path)}
                className="font-mono text-[12px] px-1.5 py-0.5 rounded border border-[#2b434e] text-[#a9bcc7] hover:text-white truncate max-w-[11rem]"
                title={`Inspect ${f.path}`}>
                {f.path.split('/').pop()}
              </button>
            ))}
          </div>
        )}
        {onOpenMan && (
          <button onClick={() => onOpenMan()} className="flex items-center gap-1 px-2 py-1 rounded-full border border-[#2b434e] text-[#a9bcc7] hover:text-white shrink-0">
            <BookOpen size={12} /> man
          </button>
        )}
        <button
          onClick={() => { const v = buildVm(); vmRef.current = v; setVm(v); ctxRef.current = emptyCtx('root'); setLines([{ kind: 'sys', text: '(fresh terminal state)' }]); setEditor(null); }}
          className="flex items-center gap-1 px-2 py-1 rounded-full border border-[#2b434e] text-[#a9bcc7] hover:text-white shrink-0"
          title="Reset lab state"
        >
          <RotateCcw size={12} /> reset
        </button>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* terminal */}
        <div className={`flex-1 flex flex-col min-w-0 ${vimPath ? 'hidden sm:flex' : ''}`}>
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 font-mono text-[13px] leading-relaxed cursor-text" onClick={() => !vimPath && inputRef.current?.focus()}>
            {lines.map((l, i) => (
              <div key={i} className={
                l.kind === 'in' ? 'text-[#e6f4f9]' :
                l.kind === 'err' ? 'text-[#ff4b4b]' :
                l.kind === 'sys' ? 'text-[#ce82ff]' : 'text-[#7fa3b0]'
              }>{l.text}</div>
            ))}
            {/* live input line */}
            <div className="flex items-baseline">
              <span className="text-[#ff3b30] font-bold shrink-0" style={{ textShadow: '0 0 8px rgba(238,0,0,0.5)' }}>{prompt}</span>
              <input
                ref={inputRef}
                autoFocus
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                className="flex-1 bg-transparent outline-none text-[#e6f4f9] font-mono"
                style={{ caretColor: '#58cc02' }}
                spellCheck={false}
                autoComplete="off"
              />
            </div>
          </div>
          {hintBar && <div className="border-t border-[#22323b] bg-[#0d1a20] px-3 py-2 shrink-0">{hintBar}</div>}
        </div>

        {/* real Vim pane */}
        {vimPath && (
          <div className={`flex flex-col border-l border-[#22323b] ${vimReadOnly ? 'w-1/2 min-w-0' : 'w-full sm:w-1/2'} min-h-0`}>
            <div className="flex items-center justify-between px-3 py-1 term-chrome border-b text-[12px] shrink-0">
              <span className="font-mono text-[#718d9b] truncate">{vimReadOnly ? 'read-only' : 'REAL VIM — modal editing'}</span>
              <button onClick={() => onVimClose(true)} className="p-0.5 rounded text-[#718d9b] hover:text-white"><X size={13} /></button>
            </div>
            <div className="flex-1 min-h-0">
              <VimEditor
                key={vimPath + (vimReadOnly ? ':ro' : '')}
                path={vimPath}
                initialContent={vimContent}
                onWrite={onVimWrite}
                onClose={onVimClose}
                readOnly={vimReadOnly}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export default TerminalLab;
