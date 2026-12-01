import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { SquareTerminal, BookOpen, RotateCcw, FileCode2, X, Server, RefreshCw, Wrench, Settings as SettingsIcon, Download } from 'lucide-react';
import { freshVM, getFile, resolvePath, cloneVM, simulateReboot } from '../engine/virtualSystem';
import type { RhelVM } from '../engine/virtualSystem';
import { execLine, emptyCtx, type ExecCtx } from '../engine/commandParser';
import { vimWriteToVm } from '../utils/vimBridge';
import { RNG } from '../engine/rng';
import { useVmSettings } from '../context/VmContext';
import {
  checkBridgeHealth,
  computeProvisionOps,
  execOnVmStream,
  getBridgeScriptUrl,
  inspectVm,
  interruptVmSession,
  provisionVm,
  readVmFile,
  rebootVm,
  resetVmSession,
  testVmNode,
  writeVmFile,
} from '../engine/vmAdapter';
import VimEditor from './VimEditor';

export interface TerminalLabHandle {
  getVm: () => RhelVM;
  inspectVmForGrade: (extraPaths?: string[]) => Promise<RhelVM>;
  rebootForGrade: (extraPaths?: string[], onStatus?: (msg: string) => void) => Promise<{ pre: RhelVM; post: RhelVM }>;
  reset: () => void;
}

export interface TerminalLine { kind: 'in' | 'out' | 'err' | 'sys'; text: string; }

export interface Props {
  setup?: (vm: RhelVM) => void;                       // applied on every fresh VM
  configFiles?: { path: string; content: string }[];  // staged into fresh VM + inspectable
  resetKey?: string | number;                         // changing this recreates the VM
  onOpenMan?: (cmd?: string) => void;
  hintBar?: React.ReactNode;
  persistNamespace?: string;                          // opt-in per-lab persistence key (e.g. "3:users-basics:lab-motd")
}

const WELCOME: TerminalLine[] = [
  { kind: 'sys', text: 'RHEL 10-style simulated shell — RHCSA Forge (unofficial practice environment)' },
  { kind: 'sys', text: 'Kernel 6.12.0-0.el10.x86_64 on x86_64 — type help for built-ins' },
];

// ---- per-lab persistence (opt-in via `persistNamespace`) ----

interface PersistSnapshot {
  lines: TerminalLine[];
  vm: RhelVM;
  ctx: { cwd: string; user: string; env: Record<string, string> };
}

const persistKey = (ns: string) => `rhcsa-forge:lab:${ns}`;

/** Remove the persisted snapshot for a lab namespace (used by DayWorkspace's "Reset & Re-solve Task"). */
export function clearLabPersist(namespace: string): void {
  try { window.localStorage.removeItem(persistKey(namespace)); } catch { /* storage unavailable — nothing to clear */ }
}

function tryLoadSnapshot(ns?: string): PersistSnapshot | null {
  if (!ns) return null;
  try {
    const raw = window.localStorage.getItem(persistKey(ns));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistSnapshot;
    if (!parsed || !Array.isArray(parsed.lines) || !parsed.vm || typeof parsed.vm !== 'object'
      || !parsed.ctx || typeof parsed.ctx.cwd !== 'string' || typeof parsed.ctx.user !== 'string') return null;
    return parsed;
  } catch { return null; }
}

// JSON round-trip leaves `rng` as a plain object; rebuild the RNG instance from its saved seed.
function rehydrateVM(raw: RhelVM): RhelVM {
  const seed = (raw as unknown as { rng?: { s?: number } }).rng?.s;
  raw.rng = typeof seed === 'number' ? new RNG(seed) : new RNG();
  return raw;
}

const PROMPT_W = (user: string, host: string, cwd: string) => {
  let short = cwd;
  if (cwd === '~' || cwd === '/root') short = '~';
  else if (cwd.startsWith('/root/')) short = '~' + cwd.slice('/root'.length);
  else if (cwd === '/') short = '/';
  else if (cwd.startsWith('~/')) short = cwd;
  else short = cwd.split('/').pop() || '/';
  return `[${user}@${host} ${short}]# `;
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
    let prefix = hits[0];
    for (const h of hits) { while (!h.startsWith(prefix)) prefix = prefix.slice(0, -1); }
    if (prefix.length > last.length) { parts[parts.length - 1] = prefix; return { text: parts.join(' '), replaced: true }; }
  }
  return { text: input, replaced: false };
}

function resolveRemotePath(cwd: string, target: string): string {
  if (target.startsWith('/')) return target;
  const base = cwd === '~' || !cwd ? '/root' : cwd.replace(/\/+$/, '');
  return `${base}/${target}`;
}

type EditorMatch = { kind: 'open'; path: string } | { kind: 'usage'; cmd: string } | null;

function parseEditorCommand(line: string): EditorMatch {
  const raw = line.trim();
  if (!raw || /[|;&<>]/.test(raw)) return null;
  let parts = raw.split(/\s+/);
  if (parts[0] === 'sudo') parts = parts.slice(1);
  if (!parts.length) return null;

  const cmd = parts[0];
  if (cmd === 'vim' || cmd === 'vi' || cmd === 'nano') {
    const fileArg = parts.slice(1).find(a => !a.startsWith('-'));
    if (!fileArg) return { kind: 'usage', cmd };
    return { kind: 'open', path: fileArg };
  }
  if (cmd === 'visudo') {
    if (parts.some(a => a === '-c' || a === '-cf' || a === '--check')) return null;
    const fIdx = parts.indexOf('-f');
    const target = fIdx >= 0 && parts[fIdx + 1] ? parts[fIdx + 1] : '/etc/sudoers';
    return { kind: 'open', path: target };
  }
  return null;
}

/** Prevent common pager/TUI commands from hanging a non-PTY SSH pipe */
function rewriteNonTtyCommand(line: string): string {
  const trimmed = line.trim();
  if (/^(sudo\s+)?man\s+/.test(trimmed) && !/[|;&]/.test(trimmed)) {
    return `MANPAGER=cat PAGER=cat ${trimmed} | col -b`;
  }
  if (/^(sudo\s+)?top$/.test(trimmed)) {
    return `${trimmed} -b -n 1 | head -n 30`;
  }
  if (/^(sudo\s+)?(systemctl|journalctl|timedatectl|hostnamectl|loginctl|localectl)\b/.test(trimmed)) {
    return `SYSTEMD_PAGER=cat PAGER=cat ${trimmed}`;
  }
  if (/^(sudo\s+)?(less|more)\s+/.test(trimmed) && !/[|;&]/.test(trimmed)) {
    return trimmed.replace(/^((?:sudo\s+)?)(?:less|more)\s+/, '$1cat ');
  }
  return line;
}

interface SshPromptState {
  user: string;
  host: string;
  cwd: string;
}

const TerminalLab = forwardRef<TerminalLabHandle, Props>(function TerminalLab({ setup, configFiles, resetKey, onOpenMan, hintBar, persistNamespace }, ref) {
  const vmCfg = useVmSettings();
  const isSsh = vmCfg.executionMode === 'ssh';
  const activeNode = useMemo(() => {
    const found = vmCfg.vmNodes.find(n => n.id === vmCfg.activeNodeId) ?? vmCfg.vmNodes[0];
    return found ? vmCfg.withNodePassword(found) : found;
  }, [vmCfg]);
  const sessionIdRef = useRef(`rf-${Math.random().toString(36).slice(2, 10)}`);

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

  // restore-once-per-mount: read the snapshot before the state initializers below run
  const restoreRef = useRef<PersistSnapshot | null | undefined>(undefined);
  if (restoreRef.current === undefined) restoreRef.current = tryLoadSnapshot(persistNamespace);
  const initialSnapshot = restoreRef.current;

  const [vm, setVm] = useState<RhelVM>(() => (initialSnapshot ? rehydrateVM(initialSnapshot.vm) : buildVm()));
  const vmRef = useRef(vm);
  const ctxRef = useRef<ExecCtx>(initialSnapshot
    ? { ...emptyCtx('root'), ...initialSnapshot.ctx }   // PWD/OLDPWD etc. survive the round-trip
    : emptyCtx('root'));
  const histRef = useRef<string[]>([]);
  const histIdxRef = useRef(-1);
  const candidates = useMemo(() => buildCandidates(vm), [vm]);

  // Simulator lines (restored from the persisted lab snapshot when available)
  const [lines, setLines] = useState<TerminalLine[]>(() => (initialSnapshot ? initialSnapshot.lines : WELCOME));
  const linesRef = useRef(lines);
  useEffect(() => { linesRef.current = lines; }, [lines]);
  const persistTimerRef = useRef<number | null>(null);
  // SSH per-node lines, prompts, and connection status
  const [sshLinesByNode, setSshLinesByNode] = useState<Record<string, TerminalLine[]>>({});
  const [sshPromptByNode, setSshPromptByNode] = useState<Record<string, SshPromptState>>({});
  const [nodeOnline, setNodeOnline] = useState<Record<string, 'ok' | 'err' | 'checking'>>({});
  const [bridgeOnline, setBridgeOnline] = useState<boolean | null>(null);
  const [bridgeErr, setBridgeErr] = useState('');
  const [sshRunning, setSshRunning] = useState(false);
  const [staging, setStaging] = useState(false);

  const [input, setInput] = useState('');
  const [vimPath, setVimPath] = useState<string | null>(null);
  const [vimContent, setVimContent] = useState('');
  const [vimReadOnly, setVimReadOnly] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  function writePersist() {
    if (!persistNamespace) return;
    try {
      const snapshot: PersistSnapshot = {
        lines: linesRef.current,
        vm: vmRef.current,
        ctx: { cwd: ctxRef.current.cwd, user: ctxRef.current.user, env: ctxRef.current.env },
      };
      window.localStorage.setItem(persistKey(persistNamespace), JSON.stringify(snapshot));
    } catch { /* quota exceeded, circular refs or storage disabled — skip silently */ }
  }

  function schedulePersist() {
    if (!persistNamespace) return;
    if (persistTimerRef.current !== null) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      writePersist();
    }, 250);
  }

  function cancelPersist() {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
  }

  // SSH provisioning plan (live VM mode)
  const provisionOps = useMemo(() => computeProvisionOps(setup, configFiles), [setup, configFiles]);

  // Check bridge + active node connectivity when SSH mode is active
  async function probeBridgeAndNode(node = activeNode) {
    if (!isSsh || !node) return;
    setNodeOnline(prev => ({ ...prev, [node.id]: 'checking' }));
    const h = await checkBridgeHealth(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken);
    setBridgeOnline(h.ok);
    setBridgeErr(h.ok ? '' : (h.error || 'Bridge unreachable'));
    if (!h.ok) {
      setNodeOnline(prev => ({ ...prev, [node.id]: 'err' }));
      return;
    }
    const t = await testVmNode(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, node);
    setNodeOnline(prev => ({ ...prev, [node.id]: t.ok ? 'ok' : 'err' }));
    if (t.ok) {
      setSshPromptByNode(prev => ({
        ...prev,
        [node.id]: {
          user: t.user || prev[node.id]?.user || 'root',
          host: (t.hostname || node.label || node.id).split('.')[0],
          cwd: prev[node.id]?.cwd || '~',
        },
      }));
      setSshLinesByNode(prev => {
        if (prev[node.id]?.length) return prev;
        return {
          ...prev,
          [node.id]: [
            { kind: 'sys', text: `Connected to ${node.label} (ssh ${node.sshTarget}) — ${t.os || 'RHEL'} · kernel ${t.kernel || '?'}` },
            { kind: 'sys', text: 'Real VM mode active — commands run directly on the VM. vim/vi opens the modal editor over SSH.' },
          ],
        };
      });
    } else {
      setSshLinesByNode(prev => {
        const cur = prev[node.id] ?? [];
        const msg = `SSH test failed for ${node.label} (${node.sshTarget}): ${t.error || 'connection error'}`;
        if (cur.some(l => l.text === msg)) return prev;
        return { ...prev, [node.id]: [...cur, { kind: 'err', text: msg }] };
      });
    }
  }

  useEffect(() => {
    if (isSsh && activeNode) {
      void probeBridgeAndNode(activeNode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSsh, activeNode?.id, activeNode?.sshTarget, vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken]);

  // build/restore effect: on mount and whenever resetKey changes, a persisted snapshot
  // for the current namespace wins over a fresh VM build (restores exactly what was on screen).
  useEffect(() => {
    const snap = tryLoadSnapshot(persistNamespace);
    if (snap) {
      const v = rehydrateVM(snap.vm);
      vmRef.current = v;
      setVm(v);
      ctxRef.current = { ...emptyCtx('root'), ...snap.ctx };
      histRef.current = [];
      histIdxRef.current = -1;
      linesRef.current = snap.lines;
      setLines(snap.lines);
      setInput('');
      setVimPath(null);
      return; // setup/configFiles intentionally NOT re-applied — the VM already contains their effects
    }
    const v = buildVm();
    vmRef.current = v;
    setVm(v);
    ctxRef.current = emptyCtx('root');
    histRef.current = [];
    histIdxRef.current = -1;
    linesRef.current = WELCOME;
    setLines(WELCOME);
    setInput('');
    setVimPath(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, persistNamespace]);

  useImperativeHandle(ref, () => ({
    getVm: () => vmRef.current,
    inspectVmForGrade: async (extraPaths: string[] = []) => {
      if (!isSsh || !activeNode) return vmRef.current;
      const snap = await inspectVm(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, activeNode, extraPaths);
      vmRef.current = snap;
      setVm(snap);
      return snap;
    },
    rebootForGrade: async (extraPaths: string[] = [], onStatus?: (msg: string) => void) => {
      if (!isSsh || !activeNode) {
        const pre = cloneVM(vmRef.current);
        const post = cloneVM(vmRef.current);
        simulateReboot(post);
        return { pre, post };
      }
      onStatus?.(`Inspecting pre-reboot state on ${activeNode.label} (${activeNode.sshTarget})…`);
      const pre = await inspectVm(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, activeNode, extraPaths);
      if (vmCfg.realRebootOnGrade) {
        onStatus?.(`Sending systemctl reboot to ${activeNode.label} and waiting for SSH…`);
        await rebootVm(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, sessionIdRef.current, activeNode);
        onStatus?.(`SSH back online — inspecting post-reboot state…`);
        const post = await inspectVm(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, activeNode, extraPaths);
        vmRef.current = post;
        setVm(post);
        return { pre, post };
      }
      onStatus?.('Running persistence verification against live VM configuration…');
      const post = cloneVM(pre);
      simulateReboot(post);
      return { pre, post };
    },
    reset: () => {
      if (isSsh && activeNode) {
        void resetVmSession(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, sessionIdRef.current, activeNode);
        setSshLinesByNode(prev => ({
          ...prev,
          [activeNode.id]: [{ kind: 'sys', text: `(fresh SSH session for ${activeNode.label} · ${activeNode.sshTarget})` }],
        }));
        setEditor(null);
        return;
      }
      const v = buildVm();
      vmRef.current = v;
      setVm(v);
      ctxRef.current = emptyCtx('root');
      setLines([{ kind: 'sys', text: '(fresh lab state created)' }]);
      setEditor(null);
    },
  }));

  const displayedLines = isSsh && activeNode ? (sshLinesByNode[activeNode.id] ?? []) : lines;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [displayedLines, vimPath]);

  const activeSshPrompt: SshPromptState = (activeNode && sshPromptByNode[activeNode.id]) || {
    user: 'root',
    host: activeNode?.label || 'node1',
    cwd: '~',
  };

  const prompt = isSsh
    ? PROMPT_W(activeSshPrompt.user, activeSshPrompt.host, activeSshPrompt.cwd)
    : PROMPT_W(ctxRef.current.user, 'node1', ctxRef.current.cwd);

  function push(l: TerminalLine[]) {
    if (isSsh && activeNode) {
      const nid = activeNode.id;
      setSshLinesByNode(prev => ({ ...prev, [nid]: [...(prev[nid] ?? []), ...l] }));
    } else {
      setLines(prev => [...prev, ...l]);
    }
  }

  function clearScreen() {
    if (isSsh && activeNode) {
      const nid = activeNode.id;
      setSshLinesByNode(prev => ({ ...prev, [nid]: [] }));
    } else {
      setLines([]);
    }
  }

  function setEditor(next: { path: string; content: string; readOnly: boolean } | null) {
    setVimPath(next?.path ?? null);
    setVimContent(next?.content ?? '');
    setVimReadOnly(next?.readOnly ?? false);
    if (!next) requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function stagePrerequisitesOnVm() {
    if (!isSsh || !activeNode || !provisionOps.length || staging) return;
    setStaging(true);
    try {
      await provisionVm(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, activeNode, provisionOps);
      push([{ kind: 'sys', text: `✓ Staged ${provisionOps.length} lab prerequisite(s) onto ${activeNode.label} (${activeNode.sshTarget})` }]);
    } catch (e) {
      push([{ kind: 'err', text: `Stage failed: ${e instanceof Error ? e.message : String(e)}` }]);
    } finally {
      setStaging(false);
    }
  }

  async function runSshCommand(line: string) {
    if (!activeNode) return;
    if (line === 'help') {
      push([{ kind: 'sys', text: `Live SSH mode (${activeNode.label} → ssh ${activeNode.sshTarget}). Built-ins: clear, vim/vi <file>, Ctrl+C interrupt. Switch nodes in toolbar.` }]);
      setInput('');
      return;
    }
    if (line === 'clear') {
      clearScreen();
      setInput('');
      return;
    }

    const editorMatch = parseEditorCommand(line);
    if (editorMatch?.kind === 'usage') {
      push([{ kind: 'sys', text: `Usage: ${editorMatch.cmd} <filepath> (e.g. ${editorMatch.cmd} /etc/motd) — opens the built-in modal Vim editor over SSH.` }]);
      setInput('');
      return;
    }
    if (editorMatch?.kind === 'open') {
      const fullPath = resolveRemotePath(activeSshPrompt.cwd, editorMatch.path);
      setInput('');
      try {
        const res = await readVmFile(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, activeNode, fullPath);
        if (res.isDir) {
          push([{ kind: 'err', text: `vim: ${fullPath} is a directory` }]);
          return;
        }
        setEditor({ path: fullPath, content: res.exists ? res.content : '', readOnly: false });
        push([{ kind: 'sys', text: `── editing ${fullPath} on ${activeNode.label} (NORMAL mode). :wq writes over SSH ──` }]);
      } catch (e) {
        push([{ kind: 'err', text: `Could not open ${fullPath}: ${e instanceof Error ? e.message : String(e)}` }]);
      }
      return;
    }

    const remoteLine = rewriteNonTtyCommand(line);
    setInput('');
    setSshRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const nid = activeNode.id;

    try {
      await execOnVmStream(
        vmCfg.vmBridgeUrl,
        vmCfg.vmBridgeToken,
        sessionIdRef.current,
        activeNode,
        remoteLine,
        {
          onOut: text => {
            const chunks = text.replace(/\r/g, '').split('\n');
            if (chunks[chunks.length - 1] === '') chunks.pop();
            if (chunks.length) push(chunks.map(t => ({ kind: 'out' as const, text: t })));
          },
          onErr: text => {
            const chunks = text.replace(/\r/g, '').split('\n');
            if (chunks[chunks.length - 1] === '') chunks.pop();
            if (chunks.length) push(chunks.map(t => ({ kind: 'err' as const, text: t })));
          },
          onDone: info => {
            setSshPromptByNode(prev => ({
              ...prev,
              [nid]: { user: info.user, host: info.host, cwd: info.cwd },
            }));
          },
        },
        controller.signal,
      );
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        push([{ kind: 'err', text: e instanceof Error ? e.message : String(e) }]);
      }
    } finally {
      abortRef.current = null;
      setSshRunning(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  function runCommand(raw: string) {
    const line = raw.trim();
    push([{ kind: 'in', text: `${prompt}${line}` }]);
    if (!line) return;
    histRef.current.push(line);
    histIdxRef.current = -1;

    if (isSsh) {
      void runSshCommand(line);
      return;
    }

    if (line === 'help') {
      push([{ kind: 'sys', text: 'Built-ins: man <cmd>, clear, history — ~70 real RHEL 10 commands simulated. Tab = completion, ↑/↓ = history.' }]);
      setInput('');
      schedulePersist();
      return;
    }
    const result = execLine(vmRef.current, line, ctxRef.current);
    const out = result.stdout.map(t => ({ kind: 'out' as const, text: t }));
    const err = result.stderr.map(t => ({ kind: 'err' as const, text: t }));
    push([...out, ...err]);
    if (result.cleared) clearScreen();
    if (result.editor) {
      const path = result.editor;
      const f = getFile(vmRef.current, path);
      setEditor({ path, content: f?.content ?? '', readOnly: false });
      push([{ kind: 'sys', text: `── opening real Vim (NORMAL mode first). :wq to save & quit ──` }]);
      setInput('');
      schedulePersist();
      return;
    }
    if (result.rebooted) {
      push([{ kind: 'sys', text: 'Rebooting system… (in quizzes the grader reboots on "Submit & Reboot Verify")' }]);
    }
    setInput('');
    schedulePersist();
  }

  async function onVimWrite(path: string, content: string) {
    if (isSsh && activeNode) {
      const normalized = content.endsWith('\n') ? content : content + '\n';
      try {
        const res = await writeVmFile(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, activeNode, path, normalized);
        if (!res.ok) throw new Error(res.error || 'Write failed');
        push([{ kind: 'sys', text: `── wrote ${path} to ${activeNode.label} (${normalized.split('\n').length} lines) ──` }]);
        setEditor(null);
      } catch (e) {
        push([{ kind: 'err', text: `Failed writing ${path}: ${e instanceof Error ? e.message : String(e)}` }]);
      }
      return;
    }
    vimWriteToVm(vmRef.current, path, content);
    push([{ kind: 'sys', text: `── wrote ${path} (${content.split('\n').length} lines) — back at the bash prompt ──` }]);
    setEditor(null);
    schedulePersist(); // edited file content lives in the VM — persist it
  }

  function onVimClose(forced: boolean) {
    push([{ kind: 'sys', text: forced ? '── vim closed without saving (:q!) ──' : '── vim closed ──' }]);
    setEditor(null);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (vimPath) return; // vim has the keyboard
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!sshRunning) runCommand(input);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const c = completeToken(input, candidates);
      if (c.replaced) setInput(c.text);
      else {
        const last = input.split(' ').pop() ?? '';
        const hits = candidates.filter(x => x.startsWith(last)).slice(0, 12);
        if (hits.length) push([{ kind: 'sys', text: hits.join('   ') }]);
      }
    } else if (e.key === 'ArrowUp') {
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
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      clearScreen();
    } else if (e.key === 'c' && e.ctrlKey) {
      e.preventDefault();
      if (isSsh && sshRunning && activeNode) {
        abortRef.current?.abort();
        void interruptVmSession(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, sessionIdRef.current, activeNode);
        push([{ kind: 'sys', text: '^C (session interrupted & reset)' }]);
        setSshRunning(false);
        return;
      }
      push([{ kind: 'in', text: `${prompt}${input}^C` }]);
      setInput('');
    }
  }

  async function inspectFile(p: string) {
    if (isSsh && activeNode) {
      try {
        const res = await readVmFile(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, activeNode, p);
        setEditor({ path: p, content: res.exists ? res.content : '(file not found on VM)', readOnly: true });
      } catch (e) {
        setEditor({ path: p, content: `(error reading from VM: ${e instanceof Error ? e.message : String(e)})`, readOnly: true });
      }
      return;
    }
    const f = getFile(vmRef.current, resolvePath(vmRef.current, p, ctxRef.current.cwd));
    setEditor({ path: p, content: f?.content ?? '(file not found)', readOnly: true });
  }

  const activeStatus = activeNode ? nodeOnline[activeNode.id] : undefined;
  const statusColor = !isSsh ? '#58cc02' : activeStatus === 'ok' ? '#58cc02' : activeStatus === 'checking' ? '#ffc800' : '#ff4b4b';

  return (
    <div className="h-full flex flex-col term-surface overflow-hidden">
      {/* toolbar */}
      <div className="flex items-center gap-2 px-3 py-1.5 term-chrome border-b text-xs shrink-0 flex-wrap">
        {isSsh ? <Server size={14} style={{ color: statusColor }} className="shrink-0" /> : <SquareTerminal size={14} className="text-[#58cc02] shrink-0" />}

        {isSsh ? (
          <div className="flex items-center gap-1 flex-wrap">
            {vmCfg.vmNodes.map(n => {
              const active = n.id === activeNode?.id;
              const st = nodeOnline[n.id];
              const dot = st === 'ok' ? '#58cc02' : st === 'checking' ? '#ffc800' : '#718d9b';
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => vmCfg.setActiveNodeId(n.id)}
                  title={`Switch to ${n.label} (ssh ${n.sshTarget})`}
                  className={`flex items-center gap-1.5 font-mono text-[11px] px-2 py-0.5 rounded-full border transition-colors ${
                    active
                      ? 'border-[#58cc02] bg-[#58cc02]/15 text-white font-bold'
                      : 'border-[#2b434e] text-[#a9bcc7] hover:text-white'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: dot }} />
                  <span>{n.label}</span>
                  <span className="text-[#718d9b] hidden sm:inline">({n.sshTarget})</span>
                </button>
              );
            })}
          </div>
        ) : (
          <span className="font-mono text-[#718d9b] truncate">rhel10-sim — {ctxRef.current.user}@{vmRef.current.hostname}</span>
        )}

        <div className="flex-1" />

        {isSsh && provisionOps.length > 0 && (
          <button
            type="button"
            disabled={staging}
            onClick={() => void stagePrerequisitesOnVm()}
            className="flex items-center gap-1 px-2 py-1 rounded-full border border-[#ffc800]/60 text-[#ffc800] hover:bg-[#ffc800]/10 shrink-0 disabled:opacity-40"
            title="Create this task's prerequisite test files/users on the active VM"
          >
            <Wrench size={12} /> {staging ? 'staging…' : 'stage lab'}
          </button>
        )}

        {!!(configFiles?.length) && (
          <div className="flex items-center gap-1 shrink-0">
            <FileCode2 size={12} className="text-[#1cb0f6]" />
            {configFiles.map(f => (
              <button key={f.path} onClick={() => void inspectFile(f.path)}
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
          onClick={() => vmCfg.openVmSettings()}
          className="flex items-center gap-1 px-2 py-1 rounded-full border border-[#2b434e] text-[#a9bcc7] hover:text-white shrink-0"
          title="VM / SSH Connection Settings"
        >
          <SettingsIcon size={12} /> {isSsh ? 'VMs' : 'use VM'}
        </button>
        <button
          onClick={() => {
            if (isSsh && activeNode) {
              void resetVmSession(vmCfg.vmBridgeUrl, vmCfg.vmBridgeToken, sessionIdRef.current, activeNode);
              setSshLinesByNode(prev => ({
                ...prev,
                [activeNode.id]: [{ kind: 'sys', text: `(fresh SSH session on ${activeNode.label} · ${activeNode.sshTarget})` }],
              }));
              setEditor(null);
              return;
            }
            if (persistNamespace) clearLabPersist(persistNamespace);
            cancelPersist();
            const v = buildVm(); vmRef.current = v; setVm(v); ctxRef.current = emptyCtx('root'); setLines([{ kind: 'sys', text: '(fresh terminal state)' }]); setEditor(null);
          }}
          className="flex items-center gap-1 px-2 py-1 rounded-full border border-[#2b434e] text-[#a9bcc7] hover:text-white shrink-0"
          title={isSsh ? 'Reset SSH shell session' : 'Reset lab state'}
        >
          <RotateCcw size={12} /> reset
        </button>
      </div>

      {/* Bridge offline banner when in SSH mode */}
      {isSsh && bridgeOnline === false && (
        <div className="flex items-center gap-2 flex-wrap px-3 py-2 bg-[#23171a] border-b border-[#ff4b4b]/40 text-xs text-[#f1f7fa] shrink-0">
          <span className="font-bold text-[#ff6b6b]">SSH Bridge offline</span>
          <span className="text-[#a9bcc7]">Run locally:</span>
          <code className="font-mono px-2 py-0.5 rounded bg-[#0d171c] text-[#58cc02] border border-[#2b434e]">node vm-bridge.mjs</code>
          <a
            href={getBridgeScriptUrl()}
            download="vm-bridge.mjs"
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#58cc02]/60 text-[#58cc02] hover:bg-[#58cc02]/10"
            title="Download standalone vm-bridge.mjs"
          >
            <Download size={11} /> download
          </a>
          {bridgeErr && <span className="text-[#718d9b] truncate max-w-[180px]">({bridgeErr})</span>}
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => void probeBridgeAndNode(activeNode)}
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#1cb0f6]/60 text-[#1cb0f6] hover:bg-[#1cb0f6]/10"
          >
            <RefreshCw size={11} /> Retry
          </button>
          <button
            type="button"
            onClick={() => vmCfg.setExecutionMode('sim')}
            className="px-2 py-0.5 rounded border border-[#2b434e] text-[#a9bcc7] hover:text-white"
          >
            Switch to Web Sim
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* terminal */}
        <div className={`flex-1 flex flex-col min-w-0 ${vimPath ? 'hidden sm:flex' : ''}`}>
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 font-mono text-[13px] leading-relaxed cursor-text" onClick={() => !vimPath && inputRef.current?.focus()}>
            {displayedLines.map((l, i) => (
              <div key={i} className={
                l.kind === 'in' ? 'text-[#e6f4f9] whitespace-pre-wrap break-words' :
                l.kind === 'err' ? 'text-[#ff4b4b] whitespace-pre-wrap break-words' :
                l.kind === 'sys' ? 'text-[#ce82ff] whitespace-pre-wrap break-words' : 'text-[#7fa3b0] whitespace-pre-wrap break-words'
              }>{l.text}</div>
            ))}
            {/* live input line */}
            <div className="flex items-baseline">
              <span className="text-[#ff3b30] font-bold shrink-0" style={{ textShadow: '0 0 8px rgba(238,0,0,0.5)' }}>
                {sshRunning ? `${prompt}[running…] ` : prompt}
              </span>
              <input
                ref={inputRef}
                autoFocus
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={sshRunning ? 'Ctrl+C to interrupt…' : undefined}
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
                onWrite={(p, c) => void onVimWrite(p, c)}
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
