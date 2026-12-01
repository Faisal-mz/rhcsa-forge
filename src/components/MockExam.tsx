import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { Timer, Flag, Trophy, ArrowLeft, RefreshCw, BookOpen, Zap } from 'lucide-react';
import TerminalLab, { type TerminalLabHandle } from './TerminalLab';
import ManPageDrawer from './ManPageDrawer';
import { gradeQuiz, gradeQuizWithSnapshots } from '../engine/quizGenerator';
import { simulateReboot, cloneVM } from '../engine/virtualSystem';
import { extractTaskPaths } from '../engine/vmAdapter';
import { useVmSettings } from '../context/VmContext';
import type { Day, QuizTask, QuizReport } from '../types';
import { RNG } from '../engine/rng';
import { generateDayQuiz } from '../data/curriculum';
import { Btn3D, Card3D } from './ui';
import RichText from './RichText';
import { sfxClick, sfxBuzz, sfxFanfare } from '../utils/sound';

const EXAM_MINUTES = 180;
const PASS_SCORE = 210;

// ---------- reboot overlay (same visual language as QuizArena, defined locally) ----------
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
          <span className="font-mono text-[#718d9b] tracking-widest">EX200 EXAM — SIMULATED REBOOT — node1</span>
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

function GradeBadge({ tone, children }: { tone: 'green' | 'amber' | 'red'; children: ReactNode }) {
  const map = {
    green: 'bg-duo-green/15 border-duo-green text-duo-green',
    amber: 'bg-duo-gold/15 border-duo-gold text-duo-gold',
    red: 'bg-duo-coral/15 border-duo-coral text-duo-coral',
  } as const;
  return <span className={`pill ${map[tone]}`}>{children}</span>;
}

export default function MockExam({ day, onBack }: { day: Day; onBack: () => void }) {
  const vmCfg = useVmSettings();
  const [tasks, setTasks] = useState<QuizTask[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [report, setReport] = useState<QuizReport | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [attempt, setAttempt] = useState(0);
  const [showMan, setShowMan] = useState(false);
  const [rebootLines, setRebootLines] = useState<RebootLine[] | null>(null);
  const labRef = useRef<TerminalLabHandle>(null);

  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  const taskIds = useMemo(() => tasks?.map(t => t.id).join('|') ?? '', [tasks]);

  function start() {
    setTasks(generateDayQuiz(day, new RNG()));
    setIdx(0);
    setFlagged({});
    setReport(null);
    setAttempt(a => a + 1);
    setStartedAt(Date.now());
    setNow(Date.now());
  }

  // ---------- start screen ----------
  if (!tasks) {
    return (
      <div className="flex flex-col h-full items-center justify-center gap-5 p-6 overflow-y-auto">
        <motion.div initial={{ scale: 0.85, opacity: 0, y: 18 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 18 }} className="w-full max-w-xl">
          <Card3D className="p-8 flex flex-col items-center text-center gap-4">
            <motion.div initial={{ rotate: -15 }} animate={{ rotate: 0 }} transition={{ type: 'spring', stiffness: 180, damping: 10 }}>
              <Trophy size={64} className="text-crimson-bright" />
            </motion.div>
            <h1 className="text-2xl font-black text-text-hi tracking-tight">EX200 Capstone Exam Simulator</h1>
            <div className="flex gap-2 flex-wrap justify-center">
              <span className="pill">18 tasks</span>
              <span className="pill">300 points</span>
              <span className="pill">{PASS_SCORE} to pass</span>
              <span className="pill">3-hour countdown</span>
              <span className="pill">no hints</span>
            </div>
            <div className="text-sm text-text-mid leading-relaxed max-w-md">
              <RichText text="Everything is **procedurally randomized** original practice content — treat it like a timed drill. Offline man pages are available. Good luck!" />
            </div>
            <p className="text-[11px] text-text-low max-w-md leading-relaxed">
              Unofficial study simulator (not affiliated with Red Hat, Inc.). Passing here does not guarantee an official EX200 exam pass.
            </p>
            <Btn3D variant="crimson" size="lg" onClick={() => { sfxClick(); start(); }}>
              <Timer size={17} /> Begin Exam (3h)
            </Btn3D>
            <button onClick={() => { sfxClick(); onBack(); }} className="text-xs text-text-low hover:text-text-mid flex items-center gap-1.5">
              <ArrowLeft size={12} /> back to dashboard
            </button>
          </Card3D>
        </motion.div>
      </div>
    );
  }

  const elapsedMin = startedAt ? (now - startedAt) / 60000 : 0;
  const remaining = Math.max(0, EXAM_MINUTES - elapsedMin);
  const timeCritical = remaining < 30;
  const totalSec = Math.floor(remaining * 60);
  const dispH = Math.floor(totalSec / 3600);
  const dispM = Math.floor((totalSec % 3600) / 60);
  const dispS = totalSec % 60;
  const clock = `${dispH}:${String(dispM).padStart(2, '0')}:${String(dispS).padStart(2, '0')}`;

  async function submit() {
    if (rebootLines) return;
    const handle = labRef.current;
    if (!handle || !tasks) return;

    if (vmCfg.executionMode === 'ssh') {
      const extraPaths = [...new Set(tasks.flatMap(t => extractTaskPaths(t.setup, t.configFiles, [t.prompt, t.solution])))];
      const pushLine = (text: string, tone: RebootTone = 'sys') =>
        setRebootLines(prev => [...(prev ?? []), { text, tone }]);
      setRebootLines([{ text: `🔴 EX200 live VM exam grading (${vmCfg.activeNodeId})…`, tone: 'sys' }]);
      try {
        const { pre, post } = await handle.rebootForGrade(extraPaths, msg => pushLine(msg, 'sys'));
        pushLine('Inspection complete — grading full exam.', 'ok');
        window.setTimeout(() => {
          setRebootLines(null);
          setReport(gradeQuizWithSnapshots(tasks, pre, post, false));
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
      setReport(gradeQuiz(tasks, current, false));
    }, 1800);
  }

  // ---------- report ----------
  if (report) {
    const passed = report.earned >= PASS_SCORE;
    return <ExamReport report={report} tasks={tasks} passed={passed} onNewAttempt={() => { setTasks(null); setReport(null); setStartedAt(null); }} />;
  }

  const task = tasks[Math.min(idx, tasks.length - 1)];

  return (
    <div className="flex flex-col h-full gap-3">
      {rebootLines && <RebootOverlay lines={rebootLines} />}
      {showMan && <ManPageDrawer onClose={() => setShowMan(false)} />}

      {/* exam top bar */}
      <div className="flex items-center gap-3 flex-wrap shrink-0">
        <motion.span
          animate={timeCritical ? { opacity: [1, 0.45, 1] } : { opacity: 1 }}
          transition={timeCritical ? { repeat: Infinity, duration: 1.1 } : {}}
          className={`flex items-center gap-2 font-mono font-black text-lg ${timeCritical ? 'text-duo-coral' : 'text-text-hi'}`}
        >
          <Timer size={20} className={timeCritical ? 'text-duo-coral' : 'text-crimson-bright'} />
          {clock}
        </motion.span>
        <span className="pill hidden lg:inline-flex">18 tasks · 300 pts · {PASS_SCORE} to pass</span>
        <div className="flex-1" />
        <Btn3D variant="slate" size="sm" onClick={() => { sfxClick(); setShowMan(true); }}>
          <BookOpen size={13} /> man pages (offline)
        </Btn3D>
        <Btn3D variant="crimson" size="md" onClick={() => void submit()} disabled={rebootLines !== null}>
          <RefreshCw size={15} className={rebootLines ? 'animate-spin' : ''} /> Reboot &amp; Grade Full Exam
        </Btn3D>
      </div>

      {/* task switcher pills */}
      <div className="flex gap-1.5 flex-wrap shrink-0">
        {tasks.map((t, i) => (
          <TaskPill key={t.id} i={i} active={i === idx} flagged={!!flagged[t.id]} solved={false}
            onClick={() => { sfxClick(); setIdx(i); }} />
        ))}
      </div>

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
              <span className="text-base font-extrabold text-text-hi">Task {idx + 1}</span>
              <span className="pill">{task.points} pts · {task.domain}</span>
            </div>
            <div className="text-sm text-text-mid mt-1.5 leading-relaxed"><RichText text={task.prompt} /></div>
          </div>
        </div>
      </Card3D>

      {/* terminal fills remaining height */}
      <div className="flex-1 min-h-0">
        <TerminalLab
          ref={labRef}
          setup={vm => tasks.forEach(t => t.setup?.(vm))}
          resetKey={`${attempt}#${taskIds}`}
          onOpenMan={() => setShowMan(true)}
        />
      </div>
    </div>
  );
}

// ============================================================
// Exam report — celebration + post-mortem
// ============================================================
function ExamReport({ report, tasks, passed, onNewAttempt }: { report: QuizReport; tasks: QuizTask[]; passed: boolean; onNewAttempt: () => void }) {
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

  // domain breakdown
  const byDomain: Record<string, { got: number; max: number }> = {};
  report.grades.forEach(g => {
    const d = tasks.find(t => t.id === g.taskId)?.domain ?? 'other';
    byDomain[d] = byDomain[d] ?? { got: 0, max: 0 };
    byDomain[d].got += g.earned;
    byDomain[d].max += g.points;
  });

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-4 pb-6">
        {/* celebration header */}
        <motion.div initial={{ scale: 0.85, opacity: 0, y: 18 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 18 }}>
          <Card3D className="p-6" style={{ borderColor: passed ? 'var(--color-duo-green)' : 'var(--color-duo-coral)' }}>
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-baseline gap-2">
                <span className={`text-5xl font-black tracking-tight ${passed ? 'text-duo-green' : 'text-duo-coral'}`}>{report.earned}</span>
                <span className="text-lg text-text-low font-bold">/ 300</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className={`text-xl font-black tracking-tight ${passed ? 'text-duo-green' : 'text-duo-coral'}`}>
                  {passed ? 'PASS — you are exam ready!' : `BELOW ${PASS_SCORE} — drill the weak domains and go again.`}
                </div>
                <div className="text-sm text-text-mid mt-1">
                  <RichText text={passed
                    ? `You cleared the **EX200 capstone bar of ${PASS_SCORE}**.`
                    : `You scored **${report.earned} / 300** — review the post-mortem below, then start a **new attempt**.`} />
                </div>
              </div>
            </div>

            {/* domain breakdown grid */}
            <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-2">
              {Object.entries(byDomain).map(([d, v]) => {
                const tone = v.got === v.max ? 'green' : v.got === 0 ? 'red' : 'amber';
                const color = tone === 'green' ? 'var(--color-duo-green)' : tone === 'amber' ? 'var(--color-duo-gold)' : 'var(--color-duo-coral)';
                return (
                  <div key={d} className="rounded-xl p-2.5 border-2" style={{ borderColor: color, background: 'var(--surface-raised)' }}>
                    <div className="text-[12px] font-mono text-text-low truncate" title={d}>{d}</div>
                    <div className="font-mono text-sm font-bold" style={{ color }}>{v.got}/{v.max}</div>
                  </div>
                );
              })}
            </div>
          </Card3D>
        </motion.div>

        {/* per-task rows */}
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

        {/* new attempt */}
        <div className="flex justify-center pt-2">
          <Btn3D variant="crimson" size="lg" onClick={() => { sfxClick(); onNewAttempt(); }}>
            <RefreshCw size={17} /> New Exam Attempt
          </Btn3D>
        </div>
      </div>
    </div>
  );
}
