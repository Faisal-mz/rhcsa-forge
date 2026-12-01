import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  ShieldCheck, RotateCcw, Lightbulb, Flag, CheckCircle2, XCircle, RefreshCw, BookOpen,
  Check, X as XIcon, ChevronLeft, ChevronRight, History, AlertTriangle, Zap,
} from 'lucide-react';
import TerminalLab, { type TerminalLabHandle } from './TerminalLab';
import { gradeQuiz, gradeQuizWithSnapshots } from '../engine/quizGenerator';
import { simulateReboot, cloneVM } from '../engine/virtualSystem';
import { extractTaskPaths } from '../engine/vmAdapter';
import { useVmSettings } from '../context/VmContext';
import type { QuizTask, QuizReport, TaskGrade } from '../types';
import { Btn3D, Card3D } from './ui';
import RichText from './RichText';
import { sfxClick, sfxBuzz, sfxFanfare } from '../utils/sound';

interface Props {
  tasks: QuizTask[];
  strict: boolean;
  onGraded: (report: QuizReport) => void;
  onRetry: () => void;
  report: QuizReport | null;
  onOpenMan?: () => void;
  passThreshold: number; // 90 or 100
  title: string;
  /** scopes the localStorage attempt-history key (defaults to 'quiz') */
  attemptKey?: string;
}

// ---------- attempt history (localStorage) ----------
interface AttemptRecord {
  at: number;
  tasks: QuizTask[];
  report: QuizReport;
  userCommands: Record<string, string[]>;
}
const HISTORY_PREFIX = 'rhcsa-forge:quiz-attempts:';

function loadAttempts(key: string): AttemptRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_PREFIX + key);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? (arr as AttemptRecord[]) : [];
  } catch {
    return [];
  }
}

function saveAttempt(key: string, rec: AttemptRecord) {
  try {
    const arr = loadAttempts(key);
    arr.push(rec);
    localStorage.setItem(HISTORY_PREFIX + key, JSON.stringify(arr.slice(-5)));
  } catch {
    /* storage unavailable — history is a nice-to-have */
  }
}

// ---------- reboot overlay (shared visual language, duplicated locally) ----------
type RebootTone = 'sys' | 'warn' | 'err' | 'ok';
interface RebootLine { text: string; tone: RebootTone; }
const TONE_CLASS: Record<RebootTone, string> = {
  sys: 'text-[#ce82ff]',
  warn: 'text-[#ffc800]',
  err: 'text-[#ff4b4b] font-bold',
  ok: 'text-[#58cc02] font-bold',
};

function RebootOverlay({ lines }: { lines: RebootLine[] }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.85)' }}>
      <div className="term-surface w-full max-w-xl overflow-hidden shadow-2xl">
        <div className="term-chrome flex items-center gap-2 px-4 py-2 border-b text-xs font-bold">
          <RefreshCw size={14} className="text-[#ce82ff] animate-spin" />
          <span className="font-mono text-[#718d9b] tracking-widest">SIMULATED REBOOT — node1</span>
        </div>
        <div className="p-5 font-mono text-[13px] leading-relaxed space-y-1.5">
          {lines.map((l, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0.6, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.15 + i * 0.16, duration: 0.22, ease: 'easeOut' }}
              className={TONE_CLASS[l.tone]}
            >
              {l.text}
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- question status pill (4 states: unvisited / viewed / attempted, + flag overlay) ----------
type QStatus = 'unvisited' | 'viewed' | 'attempted';

function QuestionPill({ i, status, flagged, active, onClick, interactive = true }: {
  i: number; status: QStatus; flagged: boolean; active: boolean; onClick?: () => void; interactive?: boolean;
}) {
  const base = 'relative flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold border-2 transition-colors';
  const cls = status === 'attempted'
    ? 'text-[#0b2410]'
    : status === 'viewed'
      ? 'bg-transparent text-[#1cb0f6]'
      : 'bg-transparent border-stroke text-text-low';
  const style: React.CSSProperties =
    status === 'attempted'
      ? { background: '#58cc02', borderColor: '#46a302' }
      : status === 'viewed'
        ? { border: '2px solid #1cb0f6' }
        : {};
  if (flagged) style.borderColor = '#ffc800';
  if (active) style.boxShadow = '0 0 0 2px #ff4b4b, 0 0 10px rgba(255,59,48,0.35)';
  return (
    <button
      type="button"
      onClick={interactive ? onClick : undefined}
      className={`${base} ${cls} ${interactive ? 'cursor-pointer hover:brightness-110' : 'cursor-default'}`}
      style={style}
      title={`Question ${i + 1}${flagged ? ' — flagged' : ''}`}
      aria-label={`Question ${i + 1}${flagged ? ', flagged for review' : ''}${active ? ', current' : ''}`}
      aria-current={active ? 'step' : undefined}
    >
      {i + 1}
      {status === 'attempted' && <Check size={11} strokeWidth={3.5} />}
      {flagged && <Flag size={11} className="text-duo-gold fill-duo-gold" />}
    </button>
  );
}

function PillLegend() {
  const items: { color: string; ring?: boolean; label: string }[] = [
    { color: '#1cb0f6', ring: true, label: 'Viewed' },
    { color: '#58cc02', label: 'Attempted' },
    { color: '#ffc800', ring: true, label: 'Flagged' },
  ];
  return (
    <div className="flex items-center gap-3 flex-wrap text-[11px] text-text-low" aria-hidden="true">
      {items.map(it => (
        <span key={it.label} className="flex items-center gap-1.5">
          <span
            className="inline-block w-2 h-2 rounded-full"
            style={it.ring
              ? { background: 'transparent', border: `2px solid ${it.color}` }
              : { background: it.color }}
          />
          {it.label}
        </span>
      ))}
    </div>
  );
}

// ---------- "Almost done!" untouched-questions confirmation ----------
function UntouchedModal({ answered, total, untouched, onGo, onConfirm, onClose }: {
  answered: number; total: number; untouched: number;
  onGo: () => void; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.7)' }}
      onClick={onClose}
    >
      <Card3D
        className="w-full max-w-md p-5"
        role="dialog"
        aria-modal="true"
        aria-label="Almost done!"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5">
          <AlertTriangle size={24} className="text-duo-gold shrink-0" />
          <span className="text-lg font-black text-text-hi">Almost done!</span>
        </div>
        <p className="text-sm text-text-mid mt-3 leading-relaxed">
          You have answered {answered} of {total} questions ({untouched} untouched). Submitting now will
          grade untouched questions as 0. Review unanswered questions or submit anyway?
        </p>
        <div className="mt-4 flex gap-2 flex-wrap justify-end">
          <Btn3D variant="green" size="md" autoFocus onClick={onGo}>Go to First Unanswered</Btn3D>
          <Btn3D variant="slate" size="md" onClick={onConfirm}>Submit Anyway</Btn3D>
        </div>
      </Card3D>
    </div>
  );
}

// ---------- grade badge (Immediate / Persistence axes) ----------
function GradeBadge({ tone, children, title }: { tone: 'green' | 'red'; children: ReactNode; title?: string }) {
  const map = {
    green: 'bg-duo-green/15 border-duo-green text-duo-green',
    red: 'bg-duo-coral/15 border-duo-coral text-duo-coral',
  } as const;
  return <span className={`pill ${map[tone]}`} title={title}>{children}</span>;
}

export default function QuizArena({
  tasks, strict, onGraded, onRetry, report, onOpenMan, passThreshold, title, attemptKey,
}: Props) {
  const aKey = attemptKey ?? 'quiz';
  const vmCfg = useVmSettings();
  const [idx, setIdx] = useState(0);
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [hints, setHints] = useState<Record<string, number>>({});
  const [rebootLines, setRebootLines] = useState<RebootLine[] | null>(null);
  const [statusMap, setStatusMap] = useState<Record<string, QStatus>>({});
  const [userCommands, setUserCommands] = useState<Record<string, string[]>>({});
  const [confirm, setConfirm] = useState<{ answered: number; total: number; untouched: number; firstIdx: number } | null>(null);
  const labRef = useRef<TerminalLabHandle>(null);

  const taskIds = useMemo(() => tasks.map(t => t.id).join('|'), [tasks]);
  const safeIdx = Math.min(idx, Math.max(tasks.length - 1, 0));
  const task = tasks[safeIdx];
  const isLast = safeIdx === tasks.length - 1;
  const revealed = hints[task?.id ?? ''] ?? 0;

  // fresh view state whenever a new task set lands (retry with new randomized tasks)
  useEffect(() => {
    setIdx(0);
    setHints({});
    setFlagged({});
    setStatusMap({});
    setUserCommands({});
    setConfirm(null);
  }, [taskIds]);

  // mark the active question as viewed
  useEffect(() => {
    if (!task) return;
    setStatusMap(m => (m[task.id] ? m : { ...m, [task.id]: 'viewed' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeIdx, taskIds]);

  function goPrev() {
    if (safeIdx <= 0 || rebootLines) return;
    sfxClick();
    setIdx(safeIdx - 1);
  }
  function goNext() {
    if (isLast || rebootLines) return;
    sfxClick();
    setIdx(safeIdx + 1);
  }

  // Alt+Left / Alt+Right navigation (safe: Alt never types into the terminal)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (report || rebootLines) return;
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
      else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); goNext(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, rebootLines, safeIdx, tasks.length]);

  // Escape dismisses the confirmation modal
  useEffect(() => {
    if (!confirm) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setConfirm(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm]);

  // activity detection: bubbling Enter keydowns from inside the terminal wrapper.
  // The terminal <input> holds the full typed line at Enter-time, so we can record
  // exactly what the user ran without touching TerminalLab.
  function handleTerminalKeyDown(e: React.KeyboardEvent) {
    if (e.key !== 'Enter' || !task) return;
    const target = e.target as HTMLElement;
    if (target instanceof HTMLInputElement) {
      const line = target.value.trim();
      if (!line) return; // empty prompt Enter — not an attempt
      setStatusMap(m => (m[task.id] === 'attempted' ? m : { ...m, [task.id]: 'attempted' }));
      setUserCommands(m => ({ ...m, [task.id]: [...(m[task.id] ?? []), line] }));
    } else {
      // editor pane (vim) keypress — editing files counts as activity
      setStatusMap(m => (m[task.id] === 'attempted' ? m : { ...m, [task.id]: 'attempted' }));
    }
  }

  async function doSubmit() {
    if (rebootLines) return;
    const handle = labRef.current;
    if (!handle) return;

    if (vmCfg.executionMode === 'ssh') {
      const extraPaths = [...new Set(tasks.flatMap(t => extractTaskPaths(t.setup, t.configFiles, [t.prompt, t.solution])))];
      const pushLine = (text: string, tone: RebootTone = 'sys') =>
        setRebootLines(prev => [...(prev ?? []), { text, tone }]);
      setRebootLines([{ text: `🔴 Live VM grading started (${vmCfg.activeNodeId})…`, tone: 'sys' }]);
      try {
        const { pre, post } = await handle.rebootForGrade(extraPaths, msg => pushLine(msg, 'sys'));
        pushLine('Inspection complete — grading all tasks.', 'ok');
        window.setTimeout(() => {
          setRebootLines(null);
          onGraded(gradeQuizWithSnapshots(tasks, pre, post, strict));
        }, 650);
      } catch (e) {
        pushLine(`Error: ${e instanceof Error ? e.message : String(e)}`, 'err');
        window.setTimeout(() => setRebootLines(null), 2200);
      }
      return;
    }

    const current = handle.getVm();
    const post = cloneVM(current);
    const rep = simulateReboot(post);
    const lines: RebootLine[] = [
      { text: '🔴 Reboot requested…', tone: 'sys' },
      { text: 'systemd: stopping running services…', tone: 'sys' },
      { text: 'unmounting volatile filesystems…', tone: 'sys' },
      { text: 'Booting kernel 6.12.0-0.el10.x86_64…', tone: 'sys' },
      { text: 'checking /etc/fstab … systemd … firewalld … SELinux …', tone: 'sys' },
      ...rep.reset.map(r => ({ text: `! ${r}`, tone: 'warn' as const })),
      ...(rep.emergency ? [{ text: '!! EMERGENCY MODE — broken /etc/fstab', tone: 'err' as const }] : []),
      { text: 'Boot complete — grading.', tone: 'ok' as const },
    ];
    setRebootLines(lines);
    setConfirm(null);
    window.setTimeout(() => {
      setRebootLines(null);
      onGraded(gradeQuiz(tasks, current, strict));
    }, 1650);
  }

  function requestSubmit() {
    if (rebootLines) return;
    const untouchedIdx = tasks.map((t, i) => (statusMap[t.id] === 'attempted' ? -1 : i)).filter(i => i >= 0);
    if (untouchedIdx.length > 0) {
      sfxClick();
      setConfirm({
        answered: tasks.length - untouchedIdx.length,
        total: tasks.length,
        untouched: untouchedIdx.length,
        firstIdx: untouchedIdx[0],
      });
      return;
    }
    doSubmit();
  }

  if (report) {
    return (
      <ReportView
        report={report}
        tasks={tasks}
        onRetry={onRetry}
        passThreshold={passThreshold}
        userCommands={userCommands}
        attemptKey={aKey}
      />
    );
  }

  if (!task) return null;

  // persistNamespace is additive on TerminalLab (landed by another agent); spread
  // keeps this file compiling before and after. Stable per-attempt namespace so
  // terminal history survives unmounts without thrashing on question switches.
  const persistProps = { persistNamespace: `quiz:${aKey}:vm` } as object;

  return (
    <div className="flex flex-col h-full gap-3">
      {rebootLines && <RebootOverlay lines={rebootLines} />}
      {confirm && (
        <UntouchedModal
          answered={confirm.answered}
          total={confirm.total}
          untouched={confirm.untouched}
          onGo={() => { sfxClick(); setIdx(confirm.firstIdx); setConfirm(null); }}
          onConfirm={doSubmit}
          onClose={() => setConfirm(null)}
        />
      )}

      {/* header bar — NO submit button here; submit lives in the sticky bottom bar */}
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        <ShieldCheck size={20} className="text-crimson-bright" />
        <span className="font-extrabold text-text-hi">{title}</span>
        <span className="pill">Task {safeIdx + 1} of {tasks.length}</span>
        <span className="pill">{task.points} pts · {task.domain}</span>
        <span className="pill hidden lg:inline-flex">{strict ? 'STRICT — 100% required' : `pass ≥ ${passThreshold}%`}</span>
        <div className="flex-1" />
        {onOpenMan && (
          <Btn3D variant="slate" size="sm" onClick={() => { sfxClick(); onOpenMan(); }}>
            <BookOpen size={13} /> man pages
          </Btn3D>
        )}
      </div>

      {/* question pill strip + flag-all + legend */}
      <div className="shrink-0 flex flex-col gap-1.5">
        <div className="flex gap-1.5 flex-wrap items-center">
          {tasks.map((t, i) => (
            <QuestionPill
              key={t.id}
              i={i}
              status={statusMap[t.id] ?? 'unvisited'}
              flagged={!!flagged[t.id]}
              active={i === safeIdx}
              onClick={() => { sfxClick(); setIdx(i); }}
            />
          ))}
        </div>
        <PillLegend />
      </div>

      <div className="flex-1 flex flex-col min-h-0 gap-3">
        {/* mission card */}
        <Card3D className="p-4 shrink-0">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => { sfxClick(); setFlagged(f => ({ ...f, [task.id]: !f[task.id] })); }}
              className="mt-0.5 p-1 rounded-lg border-2 transition-colors"
              style={{
                borderColor: flagged[task.id] ? 'var(--color-duo-gold)' : 'var(--stroke)',
                background: flagged[task.id] ? 'rgba(255,200,0,0.12)' : 'var(--surface-raised)',
              }}
              title={flagged[task.id] ? 'Unflag task' : 'Flag for review'}
              aria-pressed={!!flagged[task.id]}
            >
              <Flag size={15} className={flagged[task.id] ? 'text-duo-gold fill-duo-gold' : 'text-text-low'} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base font-extrabold text-text-hi">{safeIdx + 1}. <RichText text={task.title} /></span>
                <span className="pill">{task.points} pts · {task.domain}</span>
              </div>
              <div className="text-sm text-text-mid mt-1.5 leading-relaxed"><RichText text={task.prompt} /></div>
              {revealed > 0 && (
                <div className="mt-3 space-y-2">
                  {task.hints.slice(0, revealed).map((h, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-xl border-2 border-duo-gold/40 bg-duo-gold/10 px-3 py-2">
                      <Lightbulb size={14} className="mt-0.5 shrink-0 text-duo-gold" />
                      <span className="text-sm text-text-mid leading-relaxed"><RichText text={h} /></span>
                    </div>
                  ))}
                </div>
              )}
              {task.hints.length > 0 && revealed < task.hints.length && (
                <Btn3D
                  variant="slate"
                  size="sm"
                  className="mt-3"
                  onClick={() => { sfxClick(); setHints(h => ({ ...h, [task.id]: (h[task.id] ?? 0) + 1 })); }}
                >
                  + reveal hint ({revealed}/{task.hints.length})
                </Btn3D>
              )}
            </div>
          </div>
        </Card3D>

        {/* terminal fills remaining height — Enter keydowns bubble here for activity tracking */}
        <div className="flex-1 min-h-0" onKeyDown={handleTerminalKeyDown}>
          <TerminalLab
            ref={labRef}
            setup={vm => tasks.forEach(t => t.setup?.(vm))}
            resetKey={taskIds}
            onOpenMan={onOpenMan}
            {...persistProps}
          />
        </div>
      </div>

      {/* sticky bottom bar: navigation + the ONLY submit control */}
      <div
        className="sticky bottom-0 z-30 shrink-0 border-t-2 border-stroke bg-surface-raised rounded-b-2xl px-3 py-2 flex items-center gap-2 flex-wrap"
        role="navigation"
        aria-label="Quiz navigation"
      >
        <Btn3D variant="slate" size="sm" onClick={goPrev} disabled={safeIdx === 0}>
          <ChevronLeft size={15} /> Previous
        </Btn3D>
        <span className="text-sm font-bold text-text-mid px-1 whitespace-nowrap">
          Question {safeIdx + 1} of {tasks.length}
        </span>
        {!isLast && (
          <button
            type="button"
            onClick={requestSubmit}
            className="text-[12px] text-text-low hover:text-text-mid underline underline-offset-2 px-1"
          >
            Finish early…
          </button>
        )}
        <div className="flex-1" />
        {isLast ? (
          <Btn3D variant="green" size="md" onClick={requestSubmit} disabled={rebootLines !== null}>
            <RefreshCw size={15} className={rebootLines ? 'animate-spin' : ''} /> Submit &amp; Reboot Verify
          </Btn3D>
        ) : (
          <Btn3D variant="blue" size="sm" onClick={goNext} disabled={isLast}>
            Next <ChevronRight size={15} />
          </Btn3D>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Results — Duolingo celebration + per-question deep review
// ============================================================

const SECTION_LABEL = 'text-[11px] font-black tracking-widest text-text-low uppercase';

function SolutionCodeCard({ solution }: { solution: string }) {
  return (
    <div className="term-surface rounded-xl p-3 mt-1" style={{ fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace" }}>
      <div className="term-chrome text-[10px] font-black tracking-widest text-[#718d9b] mb-1.5">REFERENCE SOLUTION</div>
      <div className="text-xs text-[#58cc02] leading-relaxed select-text">
        {solution.split('\n').map((ln, i) => (
          <div key={i} className="whitespace-pre-wrap break-words">
            {ln ? <RichText text={ln} /> : <span>&nbsp;</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function ReviewCard({ index, g, task, cmds }: { index: number; g: TaskGrade; task?: QuizTask; cmds: string[] }) {
  const full = g.earned === g.points && g.points > 0;
  return (
    <motion.div initial={{ opacity: 0.6, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + index * 0.04 }}>
      <Card3D className="p-4">
        {/* header row: number + title + PASS/FAIL + axis pills */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono font-black text-text-low text-sm">{index + 1}.</span>
          <span className="text-sm font-extrabold text-text-hi min-w-0"><RichText text={g.title} /></span>
          <span className={`pill ${full ? 'bg-duo-green border-duo-green text-[#0b2410] font-black' : 'bg-duo-coral/15 border-duo-coral text-duo-coral font-black'}`}>
            {full ? 'PASS' : 'FAIL'}
          </span>
          <span className="flex-1" />
          <GradeBadge tone={g.functionOk ? 'green' : 'red'} title="Immediate check (before reboot)">
            {g.functionOk ? <Check size={12} strokeWidth={3} /> : <XIcon size={12} strokeWidth={3} />} Immediate
          </GradeBadge>
          <GradeBadge tone={g.persistOk ? 'green' : 'red'} title="Survives reboot?">
            <RefreshCw size={11} />
            {g.persistOk ? <Check size={12} strokeWidth={3} /> : <XIcon size={12} strokeWidth={3} />} Persistence
          </GradeBadge>
          <span className={`pill ${full ? 'bg-duo-green/15 border-duo-green text-duo-green' : 'bg-surface-elevated border-stroke text-text-low'}`}>
            {g.earned}/{g.points} pts
          </span>
        </div>

        {/* the task */}
        {task && (
          <div className="mt-3">
            <div className={SECTION_LABEL}>The task</div>
            <div className="text-sm text-text-mid leading-relaxed mt-0.5"><RichText text={task.prompt} /></div>
          </div>
        )}

        {/* what you ran */}
        <div className="mt-3">
          <div className={SECTION_LABEL}>What you ran</div>
          {cmds.length === 0 ? (
            <div className="text-xs text-text-low italic mt-0.5">— nothing typed —</div>
          ) : (
            <div
              className="mt-1 rounded-lg bg-surface px-2.5 py-2 border border-stroke text-xs text-text-mid leading-relaxed max-h-40 overflow-y-auto"
              style={{ fontFamily: "'JetBrains Mono', ui-monospace, monospace" }}
            >
              {cmds.map((c, i) => (
                <div key={i} className="whitespace-pre-wrap break-words"><span className="text-duo-green mr-1.5 select-none">$</span>{c}</div>
              ))}
            </div>
          )}
        </div>

        {/* why this result */}
        <div className="mt-3">
          <div className={SECTION_LABEL}>Why this result</div>
          <div className="mt-1 space-y-1">
            {g.messages.slice(0, 3).map((m, j) => (
              <div key={j} className="flex gap-1.5 text-xs text-text-low leading-relaxed">
                <span aria-hidden="true">•</span><RichText text={m} />
              </div>
            ))}
            {g.messages.length === 0 && <div className="text-xs text-text-low italic">— no checker output —</div>}
            {full && (
              <div className="text-xs text-duo-green leading-relaxed mt-1">
                <RichText text="**Immediate check: PASS** — and the configuration **survives reboot** (persistence verified). Full credit." />
              </div>
            )}
          </div>
        </div>

        {/* reference solution */}
        {task && <div className="mt-3"><SolutionCodeCard solution={task.solution} /></div>}
      </Card3D>
    </motion.div>
  );
}

function ReportView({ report, tasks, onRetry, passThreshold, userCommands, attemptKey }: {
  report: QuizReport; tasks: QuizTask[]; onRetry: () => void; passThreshold: number;
  userCommands: Record<string, string[]>; attemptKey: string;
}) {
  const passed = report.passed;
  const [showPrev, setShowPrev] = useState(false);
  const [prev, setPrev] = useState<AttemptRecord | null>(null);
  const reviewTopRef = useRef<HTMLDivElement>(null);
  const hasHistory = useMemo(() => loadAttempts(attemptKey).length > 0, [attemptKey, report]);

  useEffect(() => {
    if (passed) {
      sfxFanfare();
      confetti({
        particleCount: 180,
        spread: 80,
        origin: { y: 0.6 },
        colors: ['#58cc02', '#1cb0f6', '#ffc800', '#ee0000'],
      });
    } else {
      sfxBuzz();
    }
  }, [passed]);

  function handleRetry() {
    // persist THIS attempt before regenerating (keep last 5)
    saveAttempt(attemptKey, { at: Date.now(), tasks, report, userCommands });
    sfxClick();
    onRetry();
  }

  function togglePrev() {
    sfxClick();
    if (showPrev) {
      setShowPrev(false);
      return;
    }
    const attempts = loadAttempts(attemptKey);
    setPrev(attempts.length > 0 ? attempts[attempts.length - 1] : null);
    setShowPrev(true);
  }

  const view = showPrev && prev ? prev : null;
  const viewReport = view ? view.report : report;
  const viewTasks = view ? view.tasks : tasks;
  const viewCmds = view ? view.userCommands : userCommands;

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-4 pb-6">
        {/* celebration header + actions */}
        <motion.div initial={{ scale: 0.85, opacity: 0, y: 18 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 18 }}>
          <Card3D className="p-6" style={{ borderColor: viewReport.passed ? 'var(--color-duo-green)' : 'var(--color-duo-coral)' }}>
            <div className="flex items-center gap-4">
              {viewReport.passed
                ? <motion.div initial={{ rotate: -12 }} animate={{ rotate: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 10 }}>
                    <CheckCircle2 size={40} className="text-duo-green" />
                  </motion.div>
                : <XCircle size={40} className="text-duo-coral" />}
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {view && <span className="pill bg-duo-gold/15 border-duo-gold text-duo-gold font-black">PREVIOUS ATTEMPT</span>}
                  <span className={`text-2xl font-black tracking-tight ${viewReport.passed ? 'text-duo-green' : 'text-duo-coral'}`}>
                    {viewReport.passed ? 'PASSED — Day Complete!' : 'NOT QUITE — you can do this!'}
                  </span>
                </div>
                <div className="text-sm text-text-mid mt-1">
                  <RichText text={
                    view
                      ? `scored **${viewReport.percent}%** — **${viewReport.earned} / ${viewReport.total} points** · ${new Date(view.at).toLocaleString()}`
                      : viewReport.passed
                        ? `**${report.earned} / ${report.total} points** — every axis verified. **+${report.earned} XP** banked.`
                        : `scored **${report.percent}%** (need **${passThreshold}%)** — read the post-mortem below and try again. 💪`
                  } />
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2 flex-wrap">
              <Btn3D variant="coral" size="md" onClick={handleRetry}>
                <RotateCcw size={15} /> Retry with New Randomized Tasks
              </Btn3D>
              <Btn3D
                variant="slate"
                size="md"
                onClick={() => { sfxClick(); reviewTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
              >
                Back to Review Top
              </Btn3D>
              {hasHistory && (
                <Btn3D variant={showPrev ? 'gold' : 'slate'} size="sm" onClick={togglePrev}>
                  <History size={13} /> {showPrev ? 'Back to Current Attempt' : 'View Previous Attempt'}
                </Btn3D>
              )}
            </div>
          </Card3D>
        </motion.div>

        {/* task summary pills — green once full credit */}
        <div className={`flex gap-1.5 flex-wrap ${view ? 'opacity-70' : ''}`}>
          {viewTasks.map((t, i) => {
            const g = viewReport.grades.find(x => x.taskId === t.id);
            return <QuestionPill key={t.id} i={i} status={g && g.earned === g.points && g.points > 0 ? 'attempted' : 'unvisited'} flagged={false} active={false} interactive={false} />;
          })}
        </div>

        {/* per-question deep review */}
        <div ref={reviewTopRef} className={`space-y-3 scroll-mt-4 ${view ? 'opacity-75' : ''}`}>
          {view && (
            <div className="flex items-center gap-2">
              <span className="pill bg-duo-gold/15 border-duo-gold text-duo-gold font-black">PREVIOUS ATTEMPT</span>
              <span className="text-[11px] text-text-low">read-only — {new Date(view.at).toLocaleString()}</span>
            </div>
          )}
          {viewReport.grades.map((g, i) => (
            <ReviewCard
              key={`${view ? 'prev' : 'cur'}-${g.taskId}`}
              index={i}
              g={g}
              task={viewTasks.find(t => t.id === g.taskId)}
              cmds={viewCmds[g.taskId] ?? []}
            />
          ))}
        </div>

        {/* retry */}
        <div className="flex justify-center pt-2">
          <Btn3D variant="coral" size="lg" onClick={handleRetry}>
            <RotateCcw size={17} /> Retry with brand-new randomized tasks
          </Btn3D>
        </div>
      </div>
    </div>
  );
}
