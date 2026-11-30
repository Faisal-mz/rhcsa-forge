// REAL modal Vim — CodeMirror 6 + @replit/codemirror-vim.
// :w / :q / :q! / :wq / :x / ZZ wired to the virtual RHEL filesystem.
import { useEffect, useRef, useState } from 'react';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState, Prec } from '@codemirror/state';
import { vim, Vim, getCM } from '@replit/codemirror-vim';
import { basicSetup } from 'codemirror';
import { vimQuitBlocked, VIM_CHEAT } from '../utils/vimBridge';
import { ChevronDown, ChevronUp, Keyboard } from 'lucide-react';

export interface VimEditorProps {
  path: string;
  initialContent: string;
  onWrite: (path: string, content: string) => void;  // parent persists to the VM
  onClose: (forced: boolean) => void;                // forced=true when :q! (skip save checks)
  readOnly?: boolean;
}

type VMode = 'NORMAL' | 'INSERT' | 'VISUAL' | 'COMMAND';

// bridge so module-level Ex commands reach the currently mounted editor
let active: {
  write: () => void;
  close: (forced: boolean) => void;
  dirty: () => boolean;
  setMsg: (m: string) => void;
} | null = null;

function defineEx() {
  const reg = (name: string, fn: () => void) => { try { Vim.defineEx(name, undefined, fn); } catch { /* re-defined on HMR */ } };
  reg('w', () => active?.write());
  reg('write', () => active?.write());
  reg('q', () => {
    const blocked = vimQuitBlocked(active?.dirty() ?? false);
    if (blocked) active?.setMsg(blocked);
    else active?.close(false);
  });
  reg('q!', () => active?.close(true));
  reg('quit!', () => active?.close(true));
  reg('wq', () => { active?.write(); active?.close(false); });
  reg('x', () => { active?.write(); active?.close(false); });
}
defineEx();

const VimEditor = ({ path, initialContent, onWrite, onClose, readOnly = false }: VimEditorProps) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [mode, setMode] = useState<VMode>('NORMAL');
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<string>(`"${path}" ${Math.max(1, initialContent.split('\n').length)}L`);
  const [pos, setPos] = useState({ ln: 1, col: 1 });
  const [cheatOpen, setCheatOpen] = useState(false);
  const dirtyRef = useRef(false);
  const onWriteRef = useRef(onWrite);
  const onCloseRef = useRef(onClose);
  onWriteRef.current = onWrite;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!hostRef.current) return;

    const write = () => {
      if (readOnly) { setMsg('read-only — use the terminal to edit'); return; }
      const buf = viewRef.current?.state.doc.toString() ?? '';
      onWriteRef.current(path, buf);
      dirtyRef.current = false;
      setDirty(false);
      setMsg(`"${path}" [written]`);
    };
    const close = (forced: boolean) => {
      if (!forced && dirtyRef.current) { setMsg('E37: No write since last change (add ! to override)'); return; }
      onCloseRef.current(forced);
    };

    const modeTracker = Prec.highest(keymap.of([
      { key: 'Escape', run: () => { setMode('NORMAL'); return false; } },
      { any: (_v, e) => {
          if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return false;
          if (e.key === ':') setMode('COMMAND');
          else if (e.key === 'v' || e.key === 'V') setMode('VISUAL');
          else if ('iaIAoO'.includes(e.key)) setMode('INSERT');
          return false; // let vim handle everything
        } },
    ]));

    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: initialContent,
        extensions: [
          basicSetup,
          vim({ status: true }),
          ...(readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []),
          modeTracker,
          EditorView.theme({
            '&': { height: '100%', fontSize: '13.5px', background: 'transparent', color: '#c9e3ee' },
            '.cm-scroller': { fontFamily: '"JetBrains Mono", ui-monospace, monospace', lineHeight: '1.65', padding: '6px 0' },
            '.cm-content': { caretColor: '#58cc02' },
            '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#58cc02' },
            '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { background: 'rgba(88,204,2,0.25)' },
            '.cm-gutters': { background: 'rgba(255,255,255,0.03)', color: '#5d7a89', border: 'none' },
            '.cm-activeLine': { background: 'rgba(255,255,255,0.04)' },
            '.cm-activeLineGutter': { background: 'rgba(255,255,255,0.05)', color: '#a9bcc7' },
            '.cm-panels': { background: '#10202a', color: '#c9e3ee', borderColor: '#22323b' },
          }),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !readOnly) { dirtyRef.current = true; setDirty(true); }
            const sel = update.state.selection.main;
            const line = update.state.doc.lineAt(sel.head);
            setPos({ ln: line.number, col: sel.head - line.from + 1 });
            const vs = getCM(update.view)?.state.vim;
            if (vs?.exMode) setMode('COMMAND');
            else if (vs?.insertMode) setMode('INSERT');
            else if (vs?.visualMode) setMode('VISUAL');
            else if (!readOnly) setMode('NORMAL');
          }),
        ],
      }),
    });
    viewRef.current = view;

    if (!readOnly) {
      // ZZ (NORMAL mode) = :x — save & quit
      let lastZ = 0;
      const onKey = (e: KeyboardEvent) => {
        const vs = getCM(view)?.state.vim;
        if (vs?.insertMode || vs?.exMode) return;
        if (e.key === 'Z') {
          const now = Date.now();
          if (now - lastZ < 600) { lastZ = 0; write(); }
          else lastZ = now;
        }
      };
      view.dom.addEventListener('keydown', onKey);
      active = { write, close, dirty: () => dirtyRef.current, setMsg };
      viewRef.current = view;
      return () => {
        view.dom.removeEventListener('keydown', onKey);
        active = null;
        view.destroy();
        viewRef.current = null;
      };
    }
    viewRef.current = view;
    return () => { view.destroy(); viewRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, readOnly]);

  useEffect(() => { viewRef.current?.focus(); }, []);

  const modeColor = mode === 'INSERT' ? '#58cc02' : mode === 'VISUAL' ? '#ffc800' : mode === 'COMMAND' ? '#ee0000' : '#1cb0f6';

  return (
    <div className="flex flex-col h-full min-h-0 term-surface overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-1.5 term-chrome border-b text-xs">
        <Keyboard size={13} className="shrink-0" style={{ color: modeColor }} />
        <span className="font-mono text-[#a9bcc7] truncate">{path}</span>
        {dirty && <span className="text-[#ffc800] font-bold shrink-0">[+]</span>}
        <div className="flex-1" />
        <button onClick={() => setCheatOpen(o => !o)} className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#2b434e] text-[#a9bcc7] hover:text-white shrink-0">
          Vim Keys {cheatOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        </button>
      </div>
      {cheatOpen && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-0.5 px-3 py-2 term-chrome border-b text-[12px] font-mono">
          {VIM_CHEAT.map(k => (
            <div key={k.keys} className="flex gap-2">
              <span className="text-[#58cc02] font-bold min-w-[3.5rem]">{k.keys}</span>
              <span className="text-[#718d9b]">{k.meaning}</span>
            </div>
          ))}
        </div>
      )}
      <div ref={hostRef} className="flex-1 min-h-0 overflow-hidden" />
      <div className="flex items-center gap-2 px-2 py-1 term-chrome border-t text-[12px] font-mono">
        <span className="px-2 py-0.5 rounded font-bold shrink-0" style={{ background: modeColor, color: mode === 'VISUAL' ? '#5a4200' : '#fff' }}>{mode}</span>
        <span className="text-[#a9bcc7] truncate">{path}</span>
        {dirty && <span className="text-[#ffc800]">[+]</span>}
        <span className="flex-1 text-center text-[#c9e3ee] truncate">{msg}</span>
        <span className="text-[#718d9b] shrink-0">{pos.ln}:{pos.col}</span>
      </div>
    </div>
  );
};

export default VimEditor;
