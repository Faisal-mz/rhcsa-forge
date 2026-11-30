// ============================================================
// ExampleViewer — step-through terminal player with a live
// hidden RHEL 10 VM state inspector.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FileText, TerminalSquare, Play, ListChecks, HardDrive, RotateCcw } from 'lucide-react';
import type { WorkedExample, ExampleStep } from '../types';
import { Btn3D, Card3D } from './ui';
import { sfxClick } from '../utils/sound';
import { freshVM, cloneVM } from '../engine/virtualSystem';
import type { RhelVM } from '../engine/virtualSystem';
import { execLine, emptyCtx } from '../engine/commandParser';
import { RNG } from '../engine/rng';

const DUO_GREEN = '#58cc02';
const PROMPT = '[root@node1 ~]# ';

interface Change { path: string; content: string; isMount?: boolean; }

/** success-ish / error-ish line color heuristics for terminal output */
function outCls(line: string): string {
  const s = line.toLowerCase();
  if (/\b(complete|ok|successfully|created|added)\b/.test(s)) return 'text-[#58cc02]';
  if (/\b(error|failed)\b/.test(s)) return 'text-[#ff6b6b]';
  return 'text-[#7fa3b0]';
}

function makeVM(): RhelVM | null {
  try { return freshVM(new RNG(20261130)); } catch { return null; }
}

export default function ExampleViewer({ examples, onComplete, done }: { examples: WorkedExample[]; onComplete: () => void; done?: boolean }) {
  const [exIdx, setExIdx] = useState(0);
  const [tab, setTab] = useState<'terminal' | 'config'>('terminal');
  const [revealed, setRevealed] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [changes, setChanges] = useState<Change[]>([]);
  const vmRef = useRef<RhelVM | null>(null);
  if (vmRef.current === null) vmRef.current = makeVM();

  const ex = examples[exIdx];
  const steps = ex?.steps ?? [];

  // reset the hidden VM + player state when switching examples
  useEffect(() => {
    vmRef.current = makeVM();
    setChanges([]);
    setRevealed(0);
    setShowAll(false);
    setTab('terminal');
  }, [exIdx]);

  /** Execute one curated step against the hidden VM and diff the result. */
  const runStep = (step: ExampleStep) => {
    const vm = vmRef.current;
    if (!vm) return;
    sfxClick();
    let before: RhelVM | null = null;
    try { before = cloneVM(vm); } catch { before = null; }

    const cmds = step.cmd.split(/\n|&&/).map(s => s.trim()).filter(Boolean);
    for (const c of cmds) {
      try { execLine(vm, c, emptyCtx('root')); } catch { /* never crash on bad data */ }
    }

    const fresh: Change[] = [];
    try {
      if (before) {
        for (const [path, f] of Object.entries(vm.files)) {
          if (f.type !== 'file') continue;
          const prev = before.files[path];
          if (!prev || prev.type !== 'file' || prev.content !== f.content) {
            fresh.push({ path, content: f.content ?? '' });
          }
        }
        for (const [target, m] of Object.entries(vm.activeMounts)) {
          if (!before.activeMounts[target]) {
            fresh.push({ path: target, content: `${m.source}  (${m.fstype})`, isMount: true });
          }
        }
      }
    } catch { /* ignore */ }

    if (fresh.length) {
      const paths = new Set(fresh.map(f => f.path));
      setChanges(prev => [...fresh, ...prev.filter(e => !paths.has(e.path))]); // newest first
    }
  };

  const nextStep = () => {
    if (revealed >= steps.length) return;
    runStep(steps[revealed]);
    setRevealed(revealed + 1);
  };

  const revealAll = () => {
    for (let i = revealed; i < steps.length; i++) runStep(steps[i]);
    setRevealed(steps.length);
    setShowAll(!showAll);
  };

  const resetPlayer = () => {
    vmRef.current = makeVM();
    setChanges([]);
    setRevealed(0);
    setShowAll(false);
    sfxClick();
  };

  const visible = showAll ? steps : steps.slice(0, revealed);

  if (!ex) {
    return (
      <div className="flex flex-col h-full items-center justify-center">
        <p className="text-text-low font-bold text-sm">No worked examples for this module.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* example selector pills */}
      <div className="flex flex-wrap gap-2 px-4 pt-3">
        {examples.map((e, i) => (
          <button
            key={i}
            type="button"
            onClick={() => { if (i !== exIdx) { sfxClick(); setExIdx(i); } }}
            className={`px-3.5 py-1.5 rounded-full text-xs font-black border-2 transition-colors ${
              i === exIdx
                ? 'text-white'
                : 'bg-surface-raised border-stroke text-text-mid hover:bg-surface-hover'
            }`}
            style={i === exIdx ? { background: DUO_GREEN, borderColor: '#46a302' } : undefined}
          >
            {e.title}
          </button>
        ))}
      </div>

      {/* scrollable body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start max-w-6xl mx-auto">
          {/* left column: player / config */}
          <div>
            {ex.configTab && (
              <div className="flex gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => { if (tab !== 'terminal') { sfxClick(); setTab('terminal'); } }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black border-2 transition-colors ${
                    tab === 'terminal'
                      ? 'bg-surface-elevated border-stroke-strong text-text-hi'
                      : 'bg-surface-raised border-stroke text-text-mid hover:bg-surface-hover'
                  }`}
                >
                  <TerminalSquare size={13} /> Terminal
                </button>
                <button
                  type="button"
                  onClick={() => { if (tab !== 'config') { sfxClick(); setTab('config'); } }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black border-2 transition-colors ${
                    tab === 'config' ? 'text-white' : 'bg-surface-raised border-stroke text-text-mid hover:bg-surface-hover'
                  }`}
                  style={tab === 'config' ? { background: '#1cb0f6', borderColor: '#1899d6' } : undefined}
                >
                  <FileText size={13} /> Show Config File Result
                </button>
              </div>
            )}

            {tab === 'config' && ex.configTab ? (
              <div className="term-surface overflow-hidden">
                <div className="term-chrome flex items-center gap-2 px-4 py-2 border-b-2">
                  <FileText size={12} className="text-[#7fa3b0]" />
                  <span className="text-xs font-mono text-[#7fa3b0]">CONFIG FILE — {ex.configTab.path}</span>
                </div>
                <pre className="in-code m-3 p-3 text-[13px] leading-relaxed text-[#58cc02] whitespace-pre-wrap overflow-x-auto">
                  {ex.configTab.content}
                </pre>
              </div>
            ) : (
              <>
                {/* step player controls */}
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className="pill font-mono">Step {revealed} of {steps.length}</span>
                  <Btn3D variant="green" size="sm" onClick={nextStep} disabled={revealed >= steps.length}>
                    RUN NEXT COMMAND <Play size={13} />
                  </Btn3D>
                  <Btn3D
                    variant="slate"
                    size="sm"
                    onClick={revealAll}
                    disabled={steps.length === 0}
                  >
                    {showAll ? 'STEP MODE' : 'SHOW ALL'}
                  </Btn3D>
                  <button
                    type="button"
                    onClick={resetPlayer}
                    title="Reset player"
                    className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-black border-2 bg-surface-raised border-stroke text-text-low hover:bg-surface-hover hover:text-text-mid transition-colors"
                  >
                    <RotateCcw size={12} /> Reset
                  </button>
                </div>

                {/* terminal */}
                <div className="term-surface overflow-hidden">
                  <div className="term-chrome flex items-center gap-1.5 px-4 py-2 border-b-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f57]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#febc2e]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#28c840]" />
                    <span className="ml-2 text-xs font-mono text-[#7fa3b0]">root@node1:~ — bash</span>
                  </div>
                  <div className="p-4 font-mono text-[13px] leading-relaxed space-y-4">
                    {visible.length === 0 && (
                      <div className="text-[#7fa3b0]">
                        Press <span className="font-bold text-[#58cc02]">RUN NEXT COMMAND</span> to execute the first step…
                      </div>
                    )}
                    {visible.map((s, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0.6, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25, ease: 'easeOut' }}
                      >
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-bold select-none shrink-0" style={{ color: '#ee0000', textShadow: '0 0 8px rgba(238,0,0,0.5)' }}>
                            {PROMPT}
                          </span>
                          <span className="text-[#e8f4f8] font-semibold whitespace-pre-wrap">{s.cmd}</span>
                        </div>
                        <div className="pl-1">
                          {s.output.split('\n').filter(l => l.trim().length > 0).map((l, j) => (
                            <div key={j} className={outCls(l)}>{l}</div>
                          ))}
                        </div>
                        {s.note && (
                          <div
                            className="mt-2 pl-3 border-l-2 border-[#1cb0f6] text-[12px] leading-snug text-[#8ed0f6]"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            ↳ {s.note}
                          </div>
                        )}
                      </motion.div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* right column: live state inspector */}
          <Card3D className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <ListChecks size={16} style={{ color: DUO_GREEN }} />
              <span className="text-xs font-black tracking-widest text-text-mid">SYSTEM STATE</span>
            </div>
            {changes.length === 0 ? (
              <p className="text-xs text-text-low font-bold leading-relaxed">
                Run commands to watch files, config and mounts change on a live hidden VM.
              </p>
            ) : (
              <div className="space-y-3">
                {changes.slice(0, 4).map(c => (
                  <div key={c.path}>
                    <div className="text-[12px] font-mono text-text-low mb-1 flex items-center gap-1">
                      {c.isMount ? <HardDrive size={10} /> : <FileText size={10} />}
                      <span className="truncate">{c.path}</span>
                    </div>
                    <pre className="in-code p-2 text-[12px] leading-snug text-[#58cc02] whitespace-pre-wrap max-h-32 overflow-y-auto">
                      {c.content || '(empty file)'}
                    </pre>
                  </div>
                ))}
                {changes.length > 4 && (
                  <p className="text-[12px] text-text-low font-bold">+ {changes.length - 4} earlier change(s)</p>
                )}
              </div>
            )}
          </Card3D>
        </div>
      </div>

      {/* bottom bar */}
      <div className="flex justify-end pt-3 px-1">
        {done ? (
          <Btn3D variant="slate" size="sm" disabled>Examples Complete ✓</Btn3D>
        ) : (
          <Btn3D variant="green" size="sm" onClick={() => { sfxClick(); onComplete(); }}>
            MARK EXAMPLES COMPLETE
          </Btn3D>
        )}
      </div>
    </div>
  );
}
