import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { ShieldCheck, RotateCcw, Lightbulb, Flag, CheckCircle2, XCircle, RefreshCw, BookOpen, Zap } from 'lucide-react';
import TerminalLab, { type TerminalLabHandle } from './TerminalLab';
import { gradeQuiz, gradeQuizWithSnapshots } from '../engine/quizGenerator';
import { simulateReboot, cloneVM } from '../engine/virtualSystem';
import { extractTaskPaths } from '../engine/vmAdapter';
import { useVmSettings } from '../context/VmContext';
import type { QuizTask, QuizReport } from '../types';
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

// ---------- chunky task pill ----------
function TaskPill({ i, active, flagged, solved, onClick, interactive = true }: {
  i: number; active: boolean; flagged: boolean; solved: boolean; onClick?: () => void; interactive?: boolean;
}) {
  const cls = solved
    ? 'bg-duo-green/15 border-duo-green text-duo-green'
    : flagged
      ? 'bg-duo-gold/15 border-duo-gold text-duo-gold'
      : active
        ? 'bg-surface-elevated border-crimson-bright text-text-hi shadow-[0_0_12px_rgba(255,59,48,0.35)]'
        : 'bg-surface-elevated border-stroke text-text-low hover:bg-surface-hover hover:text-text-mid';
  return (
    <button
      type="button"
      onClick={interactive ? onClick : undefined}
      className={`relative flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold border-2 transition-colors ${cls} ${interactive ? 'cursor-pointer' : 'cursor-default'}`}
      title={`Task ${i + 1}`}
    >
      {i + 1}
      {flagged && <Flag size={11} className="fill-current" />}
    </button>
  );
}

// ---------- grade badge (Immediate / Persistence axes) ----------
function GradeBadge({ tone, children }: { tone: 'green' | 'amber' | 'red'; children: ReactNode }) {
  const map = {
    green: 'bg-duo-green/15 border-duo-green text-duo-green',
    amber: 'bg-duo-gold/15 border-duo-gold text-duo-gold',
    red: 'bg-duo-coral/15 border-duo-coral text-duo-coral',
  } as const;
  return <span className={`pill ${map[tone]}`}>{children}</span>;
}

export default function QuizArena({ tasks, strict, onGraded, onRetry, report, onOpenMan, passThreshold, title }: Props) {
  const vmCfg = useVmSettings();
  const [idx, setIdx] = useState(0);
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [hints, setHints] = useState<Record<string, number>>({});
  const [rebootLines, setRebootLines] = useState<RebootLine[] | null>(null);
  const labRef = useRef<TerminalLabHandle>(null);

  const taskIds = useMemo(() => tasks.map(t => t.id).join('|'), [tasks]);

  // fresh view state whenever a new task set lands (retry with new randomized tasks)
  useEffect(() => {
    setIdx(0);
    setHints({});
    setFlagged({});
  }, [taskIds]);

  async function submit() {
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
    window.setTimeout(() => {
      setRebootLines(null);
      onGraded(gradeQuiz(tasks, current, strict));
    }, 1650);
  }

  if (report) return <ReportView report={report} tasks={tasks} onRetry={onRetry} passThreshold={passThreshold} />;

  const task = tasks[Math.min(idx, tasks.length - 1)];
  const revealed = hints[task.id] ?? 0;

  return (
    <div className="flex flex-col h-full gap-3">
      {rebootLines && <RebootOverlay lines={rebootLines} />}

      {/* header bar */}
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        <ShieldCheck size={20} className="text-crimson-bright" />
        <span className="font-extrabold text-text-hi">{title}</span>
        <span className="pill">Task {idx + 1} of {tasks.length}</span>
        <span className="pill">{task.points} pts · {task.domain}</span>
        <span className="pill hidden lg:inline-flex">{strict ? 'STRICT — 100% required' : `pass ≥ ${passThreshold}%`}</span>
        <div className="flex-1" />
        {onOpenMan && (
          <Btn3D variant="slate" size="sm" onClick={() => { sfxClick(); onOpenMan(); }}>
            <BookOpen size={13} /> man pages
          </Btn3D>
        )}
        <Btn3D variant="crimson" size="md" onClick={() => void submit()} disabled={rebootLines !== null}>
          <RefreshCw size={15} className={rebootLines ? 'animate-spin' : ''} /> Submit &amp; Reboot Verify
        </Btn3D>
      </div>

      {/* task switcher pills */}
      <div className="flex gap-1.5 flex-wrap shrink-0">
        {tasks.map((t, i) => (
          <TaskPill
            key={t.id}
            i={i}
            active={i === idx}
            flagged={!!flagged[t.id]}
            solved={false}
            onClick={() => { sfxClick(); setIdx(i); }}
          />
        ))}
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
            >
              <Flag size={15} className={flagged[task.id] ? 'text-duo-gold fill-duo-gold' : 'text-text-low'} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base font-extrabold text-text-hi">{idx + 1}. <RichText text={task.title} /></span>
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

        {/* terminal fills remaining height */}
        <div className="flex-1 min-h-0">
          <TerminalLab
            ref={labRef}
            setup={vm => tasks.forEach(t => t.setup?.(vm))}
            resetKey={taskIds}
            onOpenMan={onOpenMan}
          />
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Results — Duolingo celebration screen
// ============================================================
function ReportView({ report, tasks, onRetry, passThreshold }: { report: QuizReport; tasks: QuizTask[]; onRetry: () => void; passThreshold: number }) {
  const passed = report.passed;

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

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-4 pb-6">
        {/* celebration header */}
        <motion.div initial={{ scale: 0.85, opacity: 0, y: 18 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 18 }}>
          <Card3D className="p-6" style={{ borderColor: passed ? 'var(--color-duo-green)' : 'var(--color-duo-coral)' }}>
            <div className="flex items-center gap-4">
              {passed
                ? <motion.div initial={{ rotate: -12 }} animate={{ rotate: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 10 }}>
                    <CheckCircle2 size={40} className="text-duo-green" />
                  </motion.div>
                : <XCircle size={40} className="text-duo-coral" />}
              <div className="min-w-0">
                <div className={`text-2xl font-black tracking-tight ${passed ? 'text-duo-green' : 'text-duo-coral'}`}>
                  {passed ? 'PASSED — Day Complete!' : 'NOT QUITE — you can do this!'}
                </div>
                <div className="text-sm text-text-mid mt-1">
                  <RichText text={passed
                    ? `**${report.earned} / ${report.total} points** — every axis verified. **+${report.earned} XP** banked.`
                    : `scored **${report.percent}%** (need **${passThreshold}%)** — read the post-mortem below and try again. 💪`} />
                </div>
              </div>
            </div>
          </Card3D>
        </motion.div>

        {/* task summary pills — green once full credit */}
        <div className="flex gap-1.5 flex-wrap">
          {tasks.map((t, i) => {
            const g = report.grades.find(x => x.taskId === t.id);
            return <TaskPill key={t.id} i={i} active={false} flagged={false} solved={!!g && g.earned === g.points && g.points > 0} interactive={false} />;
          })}
        </div>

        {/* per-task result rows */}
        <div className="space-y-3">
          {report.grades.map((g, i) => {
            const task = tasks.find(t => t.id === g.taskId);
            const full = g.earned === g.points && g.points > 0;
            const persistTone: 'green' | 'amber' | 'red' = !g.functionOk ? 'red' : g.persistOk ? 'green' : 'amber';
            return (
              <motion.div key={g.taskId} initial={{ opacity: 0.6, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 + i * 0.05 }}>
                <Card3D className="p-4">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`pill ${full ? 'bg-duo-green/15 border-duo-green text-duo-green' : 'bg-duo-coral/15 border-duo-coral text-duo-coral'}`}>
                      {g.earned}/{g.points} pts
                    </span>
                    <span className="text-sm font-extrabold text-text-hi">{i + 1}. <RichText text={g.title} /></span>
                  </div>
                  <div className="mt-2.5 flex gap-2 flex-wrap">
                    <GradeBadge tone={g.functionOk ? 'green' : 'red'}>
                      <Zap size={12} /> Immediate: {g.functionOk ? 'PASS' : 'FAIL'}
                    </GradeBadge>
                    <GradeBadge tone={persistTone}>
                      🔄 Reboot Persistence: {persistTone === 'green' ? 'PASS' : persistTone === 'amber' ? 'LOST' : 'FAIL'}
                    </GradeBadge>
                  </div>
                  {g.messages.length > 0 && (
                    <div className="mt-2.5 space-y-1">
                      {g.messages.map((m, j) => (
                        <div key={j} className="flex gap-1.5 text-xs text-text-low leading-relaxed">
                          <span>•</span><RichText text={m} />
                        </div>
                      ))}
                    </div>
                  )}
                  {task && (
                    <div className="in-code mt-3 p-2.5">
                      <div className="text-[12px] font-black tracking-widest text-text-low mb-1">REFERENCE SOLUTION</div>
                      <div className="text-xs text-[#58cc02] leading-relaxed whitespace-pre-wrap break-words">{task.solution}</div>
                    </div>
                  )}
                </Card3D>
              </motion.div>
            );
          })}
        </div>

        {/* retry */}
        <div className="flex justify-center pt-2">
          <Btn3D variant="coral" size="lg" onClick={() => { sfxClick(); onRetry(); }}>
            <RotateCcw size={17} /> Retry with brand-new randomized tasks
          </Btn3D>
        </div>
      </div>
    </div>
  );
}
