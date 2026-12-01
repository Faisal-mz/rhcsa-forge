// ============================================================
// DayWorkspace — the Duolingo-style "Focused Lesson Arena".
// Top progress header → module stepper → gated stage flow
// (slides → examples → labs → quiz) → sticky feedback bar.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, BookOpen, Check, CheckCircle2, Lock, Lightbulb, Award, ShieldCheck,
  Play, ChevronRight, FlaskConical, TerminalSquare, XCircle, Zap, RotateCcw,
  Dumbbell,
} from 'lucide-react';
import type { Day, QuizTask, QuizReport, Warmup, WarmupKind } from '../types';
import type { RhelVM } from '../engine/virtualSystem';
import type { ModuleProgress } from '../store';
import { RNG } from '../engine/rng';
import { clearLabPersist } from './TerminalLab';
import { extractTaskPaths } from '../engine/vmAdapter';
import { generateDayQuiz } from '../data/curriculum';
import SlideViewer from './SlideViewer';
import ExampleViewer from './ExampleViewer';
import TerminalLab, { type TerminalLabHandle } from './TerminalLab';
import CoachButton from './CoachButton';
import QuizArena from './QuizArena';
import { Btn3D, Card3D, ChunkyProgress, unitOfDay } from './ui';
import RichText from './RichText';
import { sfxClick, sfxChime, sfxBuzz, sfxFanfare } from '../utils/sound';

export interface DayWorkspaceProps {
  day: Day;
  progress: ModuleProgress[];        // aligned index-wise with day.modules
  quizBest: number;
  strictMode: boolean;
  coach?: { apiKey: string; model: string };
  allModulesDone: boolean;
  onExit: () => void;
  onOpenMan: () => void;
  onStageDone: (moduleId: string, stage: 'slides' | 'examples' | 'warmups') => void;
  onLabSolved: (moduleId: string, labId: string, hintsUsed: number) => void;
  onLabReset?: (moduleId: string, labId: string) => void;
  onQuizGraded: (percent: number, passed: boolean, earned: number, max: number) => void;
}

type Stage = 'slides' | 'examples' | 'warmups' | 'labs' | 'quiz';

const EMPTY_MP: ModuleProgress = { slides: false, examples: false, labs: [] };
const DUO_GREEN = '#58cc02';
const DUO_GREEN_EDGE = '#46a302';
const DUO_GOLD = '#ffc800';
const DUO_CORAL = '#ff4b4b';

interface LabFeedback { kind: 'pass' | 'persist' | 'fail'; messages: string[]; at: number; }

export default function DayWorkspace({
  day, progress, quizBest, strictMode, coach, allModulesDone,
  onExit, onOpenMan, onStageDone, onLabSolved, onLabReset, onQuizGraded,
}: DayWorkspaceProps) {
  const unit = unitOfDay(day.day);
  const passThreshold = strictMode ? 100 : 90;

  const [modIdx, setModIdx] = useState(0);
  const [stage, setStage] = useState<Stage>('slides');
  const [xpSession, setXpSession] = useState(0);
  const [quizTasks, setQuizTasks] = useState<QuizTask[] | null>(null);
  const [quizReport, setQuizReport] = useState<QuizReport | null>(null);

  // ---- labs stage state (lifted so the bottom bar can react) ----
  const [labIdx, setLabIdx] = useState(0);
  const [hintLevel, setHintLevel] = useState(0);
  const [labFeedback, setLabFeedback] = useState<LabFeedback | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [vmSnap, setVmSnap] = useState<RhelVM | null>(null);
  const labRef = useRef<TerminalLabHandle>(null);

  const mod = day.modules[modIdx];
  const mp = progress[modIdx] ?? EMPTY_MP;
  const labs = mod?.labs ?? [];
  const lab = labs[labIdx];
  const labsSolvedCount = labs.filter(l => mp.labs.includes(l.id)).length;
  const labsStageDone = labs.length > 0 && labsSolvedCount === labs.length;
  const moduleDone = !!mp.slides && !!mp.examples && labsStageDone;

  // reset per-module lab state when the module changes
  useEffect(() => {
    setLabIdx(0); setHintLevel(0); setLabFeedback(null);
  }, [modIdx]);

  // hints + feedback are per-lab; clear on lab switch
  useEffect(() => {
    setHintLevel(0); setLabFeedback(null);
  }, [labIdx]);

  // never let stale lab feedback bleed into other stages
  useEffect(() => {
    if (stage !== 'labs') setLabFeedback(null);
  }, [stage]);

  // poll a VM snapshot for the AI coach while in the lab
  useEffect(() => {
    if (!coach?.apiKey || stage !== 'labs') return;
    setVmSnap(labRef.current?.getVm() ?? null);
    const id = window.setInterval(() => setVmSnap(labRef.current?.getVm() ?? null), 2500);
    return () => window.clearInterval(id);
  }, [coach?.apiKey, stage]);

  // ---- overall day progress: avg across modules of the 3-stage thirds ----
  const overall = (() => {
    if (!day.modules.length) return 0;
    const sum = day.modules.reduce((acc, m, i) => {
      const p = progress[i] ?? EMPTY_MP;
      const labPart = m.labs.length
        ? m.labs.filter(l => p.labs.includes(l.id)).length / m.labs.length
        : 1;
      return acc + ((p.slides ? 1 : 0) + (p.examples ? 1 : 0) + (p.warmups ? 1 : 0) + labPart) / 4;
    }, 0);
    return Math.round((sum / day.modules.length) * 100);
  })();

  function handleStageDone(moduleId: string, st: 'slides' | 'examples' | 'warmups') {
    const i = day.modules.findIndex(m => m.id === moduleId);
    const p = i >= 0 ? (progress[i] ?? EMPTY_MP) : EMPTY_MP;
    if (st === 'warmups') {
      if (!p.warmups) setXpSession(x => x + 10);
      onStageDone(moduleId, st);
      return;
    }
    const already = st === 'slides' ? p.slides : p.examples;
    if (!already) setXpSession(x => x + 10);
    onStageDone(moduleId, st);
  }

  async function verifyLab() {
    if (!lab || verifying) return;
    const handle = labRef.current;
    if (!handle) return;
    setVerifying(true);
    try {
      const extraPaths = extractTaskPaths(lab.setup, lab.configFiles, [lab.prompt, lab.solution]);
      const vm = await handle.inspectVmForGrade(extraPaths);
      setVmSnap(vm);
      const r = lab.check(vm);
      if (r.functionOk && r.persistOk) {
        sfxChime();
        setLabFeedback({ kind: 'pass', messages: r.messages, at: Date.now() });
        if (!mp.labs.includes(lab.id)) {
          setXpSession(x => x + 25);
          onLabSolved(mod.id, lab.id, hintLevel);
        }
      } else if (r.functionOk && !r.persistOk) {
        sfxBuzz();
        setLabFeedback({ kind: 'persist', messages: r.messages, at: Date.now() });
      } else {
        sfxBuzz();
        setLabFeedback({ kind: 'fail', messages: r.messages, at: Date.now() });
      }
    } catch (e) {
      sfxBuzz();
      setLabFeedback({ kind: 'fail', messages: [`VM inspect error: ${e instanceof Error ? e.message : String(e)}`], at: Date.now() });
    } finally {
      setVerifying(false);
    }
  }

  /** after a passed lab: jump to the next unsolved lab, else onward */
  function advanceAfterPass() {
    sfxClick();
    setLabFeedback(null);
    const nextUnsolved = labs.findIndex((l, i) => i > labIdx && !mp.labs.includes(l.id));
    const anyUnsolved = labs.findIndex(l => !mp.labs.includes(l.id));
    if (nextUnsolved >= 0) setLabIdx(nextUnsolved);
    else if (anyUnsolved >= 0) setLabIdx(anyUnsolved);
    else if (modIdx < day.modules.length - 1) { setModIdx(modIdx + 1); setStage('slides'); }
    else setStage('quiz');
  }

  /** Reset & Re-solve: clears the persisted terminal/VM snapshot AND the solved status */
  function resetAndResolve() {
    sfxClick();
    if (!lab) return;
    clearLabPersist(`${day.day}:${mod.id}:${lab.id}`);
    labRef.current?.reset();
    onLabReset?.(mod.id, lab.id);
    setHintLevel(0);
    setLabFeedback(null);
  }

  function goQuiz() {
    sfxClick();
    setQuizTasks(generateDayQuiz(day, new RNG()));
    setQuizReport(null);
    setStage('quiz');
  }

  const hasWarmups = (mod?.warmups?.length ?? 0) > 0;
  const stages: { key: Stage; n: number; label: string; icon: typeof BookOpen; done: boolean; unlocked: boolean }[] = [
    { key: 'slides', n: 1, label: 'Micro-Slides', icon: BookOpen, done: !!mp.slides, unlocked: true },
    { key: 'examples', n: 2, label: 'Examples', icon: FlaskConical, done: !!mp.examples, unlocked: true },
    ...(hasWarmups ? [{ key: 'warmups' as Stage, n: 3, label: 'Quick Warm-Ups', icon: Dumbbell, done: !!mp.warmups, unlocked: true }] : []),
    { key: 'labs', n: hasWarmups ? 4 : 3, label: 'Hands-On Lab', icon: TerminalSquare, done: labsStageDone, unlocked: true },
    { key: 'quiz', n: hasWarmups ? 5 : 4, label: 'Mastery Quiz', icon: Award, done: quizBest >= passThreshold, unlocked: true },
  ];

  // ---- bottom bar appearance ----
  const fb = stage === 'labs' ? labFeedback : null;
  const barBg = fb
    ? fb.kind === 'pass' ? 'rgba(88,204,2,0.15)'
      : fb.kind === 'persist' ? 'rgba(255,200,0,0.12)'
        : 'rgba(255,75,75,0.15)'
    : 'var(--surface-raised)';

  const contextHint = stage === 'slides'
    ? 'Finish the slides, then keep the streak alive'
    : stage === 'examples'
      ? 'Step through worked examples command by command'
      : stage === 'warmups'
        ? 'Quick warm-up drills — build the command before the real lab'
        : stage === 'labs'
          ? 'Type real commands in the terminal, then verify'
          : 'The arena handles submission — answer every task, then Submit & Reboot Verify';

  return (
    <div className="h-full flex flex-col">
      {/* ================= TOP PROGRESS HEADER ================= */}
      <div className="flex items-center gap-2.5 px-4 pt-3 pb-2 flex-wrap shrink-0">
        <Btn3D variant="slate" size="sm" onClick={() => { sfxClick(); onExit(); }} title="Back to the learning path">
          <X size={15} />
        </Btn3D>
        <span className="pill shrink-0" style={{ color: '#ff6b6b', borderColor: 'rgba(238,0,0,0.5)', background: 'rgba(238,0,0,0.10)' }}>
          DAY {day.day}
        </span>
        <h1 className="font-black text-lg text-text-hi leading-tight truncate min-w-[120px] max-w-[340px]">
          {day.title}
        </h1>

        <div className="flex-1 min-w-[180px] px-2" title={`Day progress ${overall}%`}>
          <ChunkyProgress value={overall} color={unit.main} />
        </div>

        <span className="pill shrink-0">
          <ChevronRight size={11} /> Module {modIdx + 1}/{day.modules.length}
        </span>
        <span className="pill shrink-0" style={{ color: DUO_GOLD, borderColor: 'rgba(255,200,0,0.45)' }}>
          <Zap size={11} /> +{xpSession} XP
        </span>
        <Btn3D variant="slate" size="sm" onClick={() => { sfxClick(); onOpenMan(); }} title="Open man pages">
          <BookOpen size={15} />
        </Btn3D>
      </div>

      {/* ================= MODULE STEPPER ================= */}
      <div className="flex gap-2 px-4 pb-2 flex-wrap shrink-0">
        {day.modules.map((m, i) => {
          const p = progress[i] ?? EMPTY_MP;
          const done = !!p.slides && !!p.examples && m.labs.length > 0 && m.labs.every(l => p.labs.includes(l.id));
          const active = i === modIdx;
          return (
            <button
              key={m.id}
              onClick={() => { sfxClick(); setModIdx(i); setStage('slides'); }}
              className="pill cursor-pointer transition-transform hover:scale-[1.03] active:scale-95 min-w-0 max-w-full"
              style={active
                ? { background: unit.main, borderColor: unit.edge, color: unit.unit === 4 ? '#ffffff' : '#0b2410', boxShadow: `0 3px 0 0 ${unit.edge}` }
                : undefined}
              title={m.title}
            >
              {done && (
                <span className="w-4 h-4 rounded-full flex items-center justify-center shrink-0" style={{ background: DUO_GREEN }}>
                  <Check size={11} color="#ffffff" strokeWidth={4} />
                </span>
              )}
              <span className="truncate max-w-[220px]">{m.title}</span>
            </button>
          );
        })}
      </div>

      {/* ================= STAGE INDICATOR ================= */}
      <div className="flex px-4 pb-2 shrink-0">
        <div className="flex flex-wrap gap-1 rounded-2xl border-2 border-stroke bg-surface-raised p-1">
          {stages.map(s => {
            const activeS = stage === s.key;
            const Icon = s.done && !activeS ? CheckCircle2 : s.icon;
            return (
              <button
                key={s.key}
                disabled={!s.unlocked}
                onClick={() => { sfxClick(); setStage(s.key); }}
                className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                style={activeS
                  ? { background: unit.main, color: unit.unit === 4 ? '#ffffff' : '#0b2410' }
                  : { color: s.done ? DUO_GREEN : 'var(--text-low)' }}
                title={s.unlocked ? s.label : `${s.label} — locked`}
              >
                <Icon size={13} />
                <span className="whitespace-nowrap">{s.n}. {s.label}</span>
                {!s.unlocked && <Lock size={11} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* ================= STAGE CONTENT ================= */}
      <div className="flex-1 min-h-0 px-4 pb-2">
        {stage === 'slides' && mod && (
          <SlideViewer slides={mod.slides} onComplete={() => handleStageDone(mod.id, 'slides')} done={mp.slides} />
        )}

        {stage === 'examples' && mod && (
          <ExampleViewer examples={mod.examples} onComplete={() => handleStageDone(mod.id, 'examples')} done={mp.examples} />
        )}

        {stage === 'warmups' && mod && hasWarmups && (
          <WarmupStage
            warmups={mod.warmups!}
            done={!!mp.warmups}
            unitColor={unit.main}
            onDone={() => handleStageDone(mod.id, 'warmups')}
          />
        )}

        {stage === 'labs' && mod && (
          lab ? (
            <div className="h-full flex flex-col gap-2">
              {/* task dots */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {labs.map((l, i) => {
                  const solved = mp.labs.includes(l.id);
                  const activeL = i === labIdx;
                  return (
                    <button
                      key={l.id}
                      onClick={() => { if (i !== labIdx) { sfxClick(); setLabIdx(i); } }}
                      className="w-9 h-9 rounded-full font-black text-sm border-2 flex items-center justify-center transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                      style={{
                        background: solved ? DUO_GREEN : 'var(--surface-elevated)',
                        borderColor: activeL ? unit.main : solved ? DUO_GREEN_EDGE : 'var(--stroke)',
                        color: solved ? '#0b2410' : activeL ? unit.main : 'var(--text-low)',
                        boxShadow: activeL ? `0 0 0 3px ${unit.glow}` : undefined,
                      }}
                      title={`Task ${i + 1}${solved ? ' — solved' : ''}`}
                    >
                      {solved && !activeL ? <Check size={14} strokeWidth={4} /> : i + 1}
                    </button>
                  );
                })}
                <span className="flex-1" />
                <span className="text-xs font-black text-text-low whitespace-nowrap">
                  {labsSolvedCount}/{labs.length} SOLVED
                </span>
              </div>

              {/* mission card */}
              <Card3D className="p-4 shrink-0">
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  <span className="pill" style={{ color: unit.main, borderColor: unit.edge, background: 'transparent' }}>
                    MISSION {labIdx + 1}/{labs.length}
                  </span>
                  {mp.labs.includes(lab.id) && (
                    <span className="pill" style={{ color: DUO_GREEN, borderColor: 'rgba(88,204,2,0.45)' }}>
                      <Check size={11} strokeWidth={4} /> SOLVED
                    </span>
                  )}
                </div>

                <p className="text-sm leading-relaxed text-text-hi font-bold">
                  <RichText text={lab.prompt} />
                </p>

                {hintLevel > 0 && (
                  <div className="flex flex-col gap-1.5 mt-3">
                    {[lab.hint1, lab.hint2, lab.hint3].slice(0, hintLevel).map((h, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                        style={{ background: 'rgba(255,200,0,0.12)', border: '1.5px solid rgba(255,200,0,0.4)', color: DUO_GOLD }}
                      >
                        <Lightbulb size={12} className="mt-0.5 shrink-0" />
                        <RichText text={h} />
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 mt-3 flex-wrap">
                  {hintLevel < 3 && (
                    <Btn3D variant="slate" size="sm" onClick={() => { sfxClick(); setHintLevel(h => h + 1); }}>
                      <Lightbulb size={13} /> Hint ({hintLevel}/3)
                    </Btn3D>
                  )}
                  {coach?.apiKey && (
                    <CoachButton prompt={lab.prompt} vm={vmSnap} apiKey={coach.apiKey} model={coach.model} />
                  )}
                  <div className="flex-1" />
                  <Btn3D
                    variant="slate"
                    onClick={resetAndResolve}
                    title="Clear this task's terminal history and solved status, then re-solve from scratch"
                  >
                    <RotateCcw size={13} /> Reset & Re-solve Task
                  </Btn3D>
                  <Btn3D variant="green" disabled={verifying} onClick={() => void verifyLab()}>{verifying ? 'Inspecting VM…' : 'Verify Solution'}</Btn3D>
                </div>
              </Card3D>

              {/* terminal fills the rest */}
              <div className="flex-1 min-h-0">
                <TerminalLab
                  ref={labRef}
                  setup={lab.setup}
                  configFiles={lab.configFiles}
                  resetKey={lab.id + ':' + modIdx}
                  persistNamespace={`${day.day}:${mod.id}:${lab.id}`}
                  onOpenMan={onOpenMan}
                />
              </div>
            </div>
          ) : (
            <div className="h-full flex items-center justify-center">
              <p className="text-text-low font-bold text-sm">No labs for this module.</p>
            </div>
          )
        )}

        {stage === 'quiz' && (
          quizTasks ? (
            <QuizArena
              tasks={quizTasks}
              strict={strictMode}
              report={quizReport}
              passThreshold={passThreshold}
              attemptKey={`day${day.day}`}
              title={`Day ${day.day} Mastery Quiz`}
              onOpenMan={onOpenMan}
              onGraded={r => {
                setQuizReport(r);
                onQuizGraded(r.percent, r.passed, r.earned, r.total);
                if (r.passed) sfxFanfare();
              }}
              onRetry={goQuiz}
            />
          ) : (
            <div className="h-full flex items-center justify-center p-4 overflow-y-auto">
              <Card3D className="max-w-lg w-full p-7 flex flex-col items-center gap-4 text-center">
                <ShieldCheck size={46} color="#ee0000" style={{ filter: 'drop-shadow(0 0 12px rgba(238,0,0,0.45))' }} />
                <div>
                  <div className="font-black text-xl text-text-hi">Day {day.day} Mastery Quiz</div>
                  <p className="text-sm text-text-mid font-bold leading-relaxed mt-2">
                    Procedurally randomized hands-on tasks — type real commands, edit configs, and survive the
                    reboot-verify grader. Pass with <RichText text={`**≥${passThreshold}%**`} />
                    {strictMode ? ' (STRICT mode: a flawless 100%)' : ''} to complete the day.
                  </p>
                </div>
                {quizBest > 0 && (
                  <span className="pill" style={{ color: DUO_GOLD, borderColor: 'rgba(255,200,0,0.45)' }}>
                    <Award size={12} /> Best score: {quizBest}%
                  </span>
                )}
                <Btn3D variant="crimson" size="lg" onClick={goQuiz}>Start Day Quiz</Btn3D>
              </Card3D>
            </div>
          )
        )}
      </div>

      {/* ================= STICKY BOTTOM FEEDBACK BAR ================= */}
      <footer
        className="shrink-0 border-t-2 border-stroke z-10 relative min-h-[64px] px-4 py-2 flex items-center"
        style={{ backgroundColor: barBg, transition: 'background-color 0.35s ease' }}
      >
        <AnimatePresence mode="wait" initial={false}>
          {fb ? (
            <motion.div
              key={fb.kind + fb.at}
              initial={{ opacity: 0.6, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="flex items-center gap-3 w-full min-w-0 flex-wrap"
            >
              {fb.kind === 'pass' && <CheckCircle2 size={22} color={DUO_GREEN} className="shrink-0" />}
              {fb.kind === 'persist' && <Lightbulb size={22} color={DUO_GOLD} className="shrink-0" />}
              {fb.kind === 'fail' && <XCircle size={22} color={DUO_CORAL} className="shrink-0" />}

              <div className="flex-1 min-w-0 text-[13px] font-black leading-snug">
                {fb.kind === 'pass' && (
                  <span style={{ color: DUO_GREEN }}>
                    <RichText text="**Awesome! Reboot-persistent!** +25 XP" />
                  </span>
                )}
                {fb.kind === 'persist' && (
                  <span style={{ color: DUO_GOLD }}>
                    <RichText text="**Works now — but will it survive a reboot?**" />
                    {fb.messages.length > 0 && (
                      <span className="block font-bold text-text-mid mt-0.5">
                        <RichText text={fb.messages.slice(0, 2).join(' • ')} />
                      </span>
                    )}
                  </span>
                )}
                {fb.kind === 'fail' && (
                  <span style={{ color: DUO_CORAL }}>
                    <RichText text="**Not solved yet —**" />{' '}
                    {fb.messages.length > 0
                      ? <RichText text={fb.messages.slice(0, 2).join(' • ')} className="text-text-mid" />
                      : <span className="text-text-mid">check the terminal output and try again.</span>}
                  </span>
                )}
              </div>

              {fb.kind === 'pass' && (
                <Btn3D variant="green" size="sm" onClick={advanceAfterPass}>
                  Continue <Play size={13} />
                </Btn3D>
              )}
              {fb.kind === 'persist' && (
                <Btn3D variant="gold" size="sm" onClick={() => setLabFeedback(null)}>
                  Reboot-Proof It
                </Btn3D>
              )}
              {fb.kind === 'fail' && (
                <Btn3D variant="coral" size="sm" onClick={() => setLabFeedback(null)}>
                  Try Again
                </Btn3D>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="neutral"
              initial={{ opacity: 0.6, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="flex items-center gap-3 w-full min-w-0"
            >
              <span className="text-xs font-black text-text-low truncate hidden sm:block">{contextHint}</span>
              <div className="flex-1" />
              {stage === 'slides' && (
                <Btn3D variant="green" size="md" disabled={!mp.slides} onClick={() => { sfxClick(); setStage('examples'); }}>
                  Continue <Play size={14} />
                </Btn3D>
              )}
              {stage === 'examples' && (
                <Btn3D variant="green" size="md" disabled={!mp.examples} onClick={() => { sfxClick(); setStage(hasWarmups ? 'warmups' : 'labs'); }}>
                  Continue <Play size={14} />
                </Btn3D>
              )}
              {stage === 'warmups' && (
                <Btn3D variant="green" size="md" onClick={() => { sfxClick(); setStage('labs'); }}>
                  Continue <Play size={14} />
                </Btn3D>
              )}
              {stage === 'labs' && (
                <Btn3D variant="green" size="md" disabled={verifying} onClick={() => void verifyLab()}>
                  {verifying ? 'Inspecting VM…' : 'Check Solution'}
                </Btn3D>
              )}
              {stage === 'quiz' && (
                <Btn3D variant="slate" size="md" onClick={() => { sfxClick(); setStage('slides'); }}>
                  Back to Modules
                </Btn3D>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </footer>
    </div>
  );
}


// ============================================================
// WarmupStage — concrete quick warm-ups (Stage 3, before Labs)
// Four kinds: build (word bank), chain (multi-step builder),
// missing (pick the missing flag/operator), mistake (spot the mistake).
// ============================================================

const WU_GREEN = '#58cc02';
const WU_GOLD = '#ffc800';
const WU_CORAL = '#ff4b4b';
const WU_BLUE = '#1cb0f6';

const KIND_META: Record<WarmupKind, { label: string; color: string }> = {
  build: { label: 'Command Builder', color: WU_GREEN },
  chain: { label: 'Chain Builder', color: WU_BLUE },
  missing: { label: 'Missing Piece', color: WU_GOLD },
  mistake: { label: 'Spot the Mistake', color: WU_CORAL },
};

interface WarmupStageProps {
  warmups: Warmup[];
  done: boolean;
  unitColor: string;
  onDone: () => void;
}

function WarmupStage({ warmups, done, unitColor, onDone }: WarmupStageProps) {
  const [idx, setIdx] = useState(0);
  const [answered, setAnswered] = useState<(null | boolean)[]>(() => warmups.map(() => null));
  const [selection, setSelection] = useState<string[]>([]);       // build/chain: picked tiles
  const [choice, setChoice] = useState<string | null>(null);      // missing: picked option
  const [pickedLine, setPickedLine] = useState<string | null>(null); // mistake: picked line
  const [solvedAll, setSolvedAll] = useState(false);

  const wu = warmups[idx];
  const status = answered[idx];

  function mark(ok: boolean) {
    setAnswered(a => a.map((v, i) => (i === idx ? (v ?? ok) : v)));
  }

  // reset transient picks when moving between warm-ups
  useEffect(() => { setSelection([]); setChoice(null); setPickedLine(null); }, [idx]);

  function next() {
    sfxClick();
    if (idx < warmups.length - 1) setIdx(idx + 1);
    else { setSolvedAll(true); sfxChime(); onDone(); }
  }

  function retry() { sfxBuzz(); setSelection([]); setChoice(null); setPickedLine(null); }

  // ---- grading per kind ----
  function checkBuild(): boolean {
    return !!wu.answer && selection.length === wu.answer.length && wu.answer.every((t, i) => selection[i] === t);
  }
  function checkMissing(): boolean { return !!wu.options && choice === wu.options[0]; }
  function checkMistake(): boolean { return pickedLine != null && pickedLine === wu.answerLine; }

  function grade() {
    if (status != null) return;
    sfxClick();
    const ok = wu.kind === 'missing' ? checkMissing() : wu.kind === 'mistake' ? checkMistake() : checkBuild();
    mark(ok);
    if (ok) sfxChime(); else sfxBuzz();
  }

  const remaining = warmups.filter((_, i) => answered[i] == null).length;

  return (
    <div className="h-full flex flex-col gap-2 overflow-y-auto">
      {/* header row */}
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        {warmups.map((_, i) => {
          const st = answered[i];
          const active = i === idx;
          return (
            <button
              key={i}
              onClick={() => { sfxClick(); setIdx(i); }}
              className="w-8 h-8 rounded-full font-black text-xs border-2 flex items-center justify-center transition-transform hover:scale-105 active:scale-95 cursor-pointer"
              style={{
                background: st === true ? WU_GREEN : st === false ? 'var(--surface-elevated)' : 'var(--surface-elevated)',
                borderColor: active ? unitColor : st === true ? WU_GREEN : 'var(--stroke)',
                color: st === true ? '#0b2410' : active ? unitColor : 'var(--text-low)',
                boxShadow: active ? `0 0 0 3px ${unitColor}33` : undefined,
              }}
              title={`Warm-up ${i + 1}`}
            >
              {st === true ? <Check size={13} strokeWidth={4} /> : st === false ? <X size={12} strokeWidth={3} /> : i + 1}
            </button>
          );
        })}
        <span className="flex-1" />
        <span className="text-xs font-black text-text-low whitespace-nowrap">
          {warmups.length - remaining}/{warmups.length} WARM-UPS
        </span>
      </div>

      {/* drill card */}
      <Card3D className="p-4 shrink-0">
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="pill" style={{ color: KIND_META[wu.kind].color, borderColor: KIND_META[wu.kind].color + '77', background: 'transparent' }}>
            <Dumbbell size={11} /> {KIND_META[wu.kind].label}
          </span>
          <span className="pill" style={{ color: 'var(--text-low)', background: 'transparent' }}>
            {idx + 1}/{warmups.length}
          </span>
        </div>

        <p className="text-sm leading-relaxed text-text-hi font-bold">
          <RichText text={wu.prompt} />
        </p>

        {/* ---- build / chain: word bank ---- */}
        {(wu.kind === 'build' || wu.kind === 'chain') && (
          <div className="mt-3">
            <div className="min-h-[44px] rounded-xl border-2 border-dashed border-stroke bg-surface p-2 flex flex-wrap gap-1.5 items-center">
              {selection.length === 0 && <span className="text-xs text-text-low font-bold px-1">Tap the tiles in the right order…</span>}
              {selection.map((t, i) => (
                <button
                  key={i}
                  onClick={() => { if (status == null) { sfxClick(); setSelection(sel => sel.filter((_, j) => j !== i)); } }}
                  className="in-code text-[12.5px] font-bold px-2 py-1 rounded-lg cursor-pointer transition-transform hover:scale-105"
                  style={{ background: 'rgba(28,176,246,0.12)', border: '1.5px solid rgba(28,176,246,0.5)', color: WU_BLUE }}
                  title="Remove"
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[...(wu.tiles ?? []), ...(wu.distractors ?? [])]
                .map(t => ({ t, used: selection.includes(t) && selection.indexOf(t) >= 0 }))
                // allow repeated tiles by counting usage
                .map((x, i, arr) => ({ ...x, usedCount: selection.filter(sel => sel === x.t).length, tileTotal: arr.filter(y => y.t === x.t).length }))
                .map((x, i) => {
                  const exhausted = x.usedCount >= (x.tileTotal || 1);
                  return (
                    <button
                      key={i}
                      disabled={exhausted || status != null}
                      onClick={() => { sfxClick(); setSelection(sel => [...sel, x.t]); }}
                      className="text-[13px] font-bold px-2.5 py-1.5 rounded-xl cursor-pointer transition-transform hover:scale-105 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"
                      style={{
                        background: x.t.startsWith('-') || ['>', '>>', '2>', '2>>', '&>', '|', '&&', '||', ';'].includes(x.t)
                          ? 'rgba(255,200,0,0.10)' : 'rgba(88,204,2,0.10)',
                        border: `1.5px solid ${x.t.startsWith('-') || ['>', '>>', '2>', '2>>', '&>', '|', '&&', '||', ';'].includes(x.t) ? 'rgba(255,200,0,0.45)' : 'rgba(88,204,2,0.45)'}`,
                        color: x.t.startsWith('-') || ['>', '>>', '2>', '2>>', '&>', '|', '&&', '||', ';'].includes(x.t) ? WU_GOLD : WU_GREEN,
                      }}
                    >
                      {x.t}
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        {/* ---- missing: show broken command + options ---- */}
        {wu.kind === 'missing' && (
          <div className="mt-3">
            {wu.broken && (
              <div className="font-mono text-[12.5px] px-3 py-2 rounded-lg bg-surface-elevated border border-stroke text-text-hi overflow-x-auto whitespace-nowrap mb-2">
                <span className="text-text-low font-black mr-2">$</span>
                <RichText text={wu.broken.replace('[ ___ ]', '**[ ___ ]**')} />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
            {(wu.options ?? []).map(opt => {
              const isAnswer = opt === wu.options![0];
              const chosen = choice === opt;
              const reveal = status != null;
              const bg = reveal && isAnswer ? 'rgba(88,204,2,0.18)' : chosen ? 'rgba(255,75,75,0.12)' : 'var(--surface-elevated)';
              const border = reveal && isAnswer ? WU_GREEN : chosen ? WU_CORAL : 'var(--stroke)';
              return (
                <button
                  key={opt}
                  onClick={() => { if (status == null) { sfxClick(); setChoice(opt); } }}
                  className="text-[13px] font-bold px-3 py-1.5 rounded-xl cursor-pointer transition-transform hover:scale-105 active:scale-95"
                  style={{ background: bg, border: `1.5px solid ${border}`, color: reveal && isAnswer ? '#0b2410' : 'var(--text-hi)' }}
                >
                  {opt}
                </button>
              );
            })}
            </div>
          </div>
        )}

        {/* ---- mistake: pick the wrong line ---- */}
        {wu.kind === 'mistake' && wu.badCmd && (
          <div className="mt-3 flex flex-col gap-1.5">
            {wu.badCmd.split('\n').filter(Boolean).map((line, i) => {
              const chosen = pickedLine === line;
              const reveal = status != null;
              const isAnswer = line === wu.answerLine;
              const bg = reveal && isAnswer ? 'rgba(255,75,75,0.14)' : chosen ? 'rgba(28,176,246,0.10)' : 'var(--surface-elevated)';
              const border = reveal && isAnswer ? WU_CORAL : chosen ? 'rgba(28,176,246,0.6)' : 'var(--stroke)';
              return (
                <button
                  key={i}
                  onClick={() => { if (status == null) { sfxClick(); setPickedLine(line); } }}
                  className="text-left font-mono text-[12.5px] px-3 py-2 rounded-lg cursor-pointer transition-colors hover:bg-surface-hover w-full text-text-hi"
                  style={{ background: bg, border: `1.5px solid ${border}` }}
                >
                  <span className="text-text-low font-black mr-2">$</span>{line}
                </button>
              );
            })}
          </div>
        )}

        {/* ---- feedback + explain ---- */}
        {status != null && (
          <div
            className="mt-3 rounded-xl px-3 py-2 text-[13px] font-bold leading-relaxed"
            style={{
              background: status ? 'rgba(88,204,2,0.12)' : 'rgba(255,75,75,0.10)',
              border: `1.5px solid ${status ? 'rgba(88,204,2,0.5)' : 'rgba(255,75,75,0.45)'}`,
              color: status ? WU_GREEN : WU_CORAL,
            }}
          >
            {status ? <RichText text="**Correct!**" /> : <RichText text="**Not quite.**" />}
            <span className="block text-text-mid mt-1"><RichText text={wu.explain} /></span>
          </div>
        )}

        <div className="flex items-center gap-2 mt-3 flex-wrap">
          {status == null ? (
            <>
              <Btn3D variant="green" size="sm" onClick={grade} disabled={wu.kind === 'missing' ? !choice : wu.kind === 'mistake' ? !pickedLine : selection.length === 0}>
                Check Answer
              </Btn3D>
              {(wu.kind === 'build' || wu.kind === 'chain') && selection.length > 0 && (
                <Btn3D variant="slate" size="sm" onClick={() => { sfxClick(); setSelection([]); }}>Clear</Btn3D>
              )}
            </>
          ) : (
            <Btn3D variant={status ? 'green' : 'coral'} size="sm" onClick={status ? next : retry}>
              {status ? (idx < warmups.length - 1 ? 'Next Warm-Up' : 'Finish Warm-Ups') : 'Try Again'} <Play size={13} />
            </Btn3D>
          )}
          <div className="flex-1" />
          {done && <span className="pill" style={{ color: WU_GREEN, borderColor: 'rgba(88,204,2,0.45)' }}><Check size={11} strokeWidth={4} /> Warm-Ups Done</span>}
        </div>
      </Card3D>

      {solvedAll && (
        <div className="text-center text-xs font-black text-text-low py-1">All warm-ups complete — head to the Hands-On Lab!</div>
      )}
    </div>
  );
}
