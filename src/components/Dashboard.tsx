// ============================================================
// Dashboard — Duolingo-style Learning Path home screen
// Winding 20-day node path inside 4 color-coded units + sticky stats sidebar.
// ============================================================
import { useState } from 'react';
import type { CSSProperties } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Flame, Lock, Crown, Trophy, Zap, BookOpen, ChevronDown,
  Settings, GraduationCap, Sparkles, Target, CalendarCheck, Wrench, EyeOff, RotateCcw, Server, Monitor,
} from 'lucide-react';
import type { Progress } from '../store';
import { readiness, streakCount, dayProgress } from '../store';
import { useVmSettings } from '../context/VmContext';
import type { Day } from '../types';
import { Btn3D, Card3D, ChunkyProgress, UNITS, unitOfDay } from './ui';
import type { UnitTheme } from './ui';
import RichText from './RichText';
import { sfxClick } from '../utils/sound';

// ---------- helpers ----------
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type NodeState = 'completed' | 'active' | 'locked';

function lessonsTouched(progress: Progress, day: Day): number {
  const dp = dayProgress(progress, day.day);
  return day.modules.filter(m => {
    const mp = dp.modules[m.id];
    return !!mp && (mp.slides || mp.examples || mp.labs.length > 0);
  }).length;
}

// ---------- readiness gauge (animated circular SVG) ----------
function ReadinessGauge({ value }: { value: number }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative w-20 h-20 shrink-0">
      <svg viewBox="0 0 80 80" className="w-20 h-20 -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--stroke)" strokeWidth="8" />
        <motion.circle
          cx="40" cy="40" r={r} fill="none"
          stroke="var(--color-duo-green)" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (c * value) / 100 }}
          transition={{ duration: 1.1, ease: 'easeOut' }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="text-lg font-black text-text-hi">
          {value}<span className="text-[12px] text-text-mid">%</span>
        </span>
      </div>
    </div>
  );
}

// ---------- unit banner ----------
function UnitBanner({ unit, days, progress, expanded, onToggle }: {
  unit: UnitTheme; days: Day[]; progress: Progress; expanded: boolean; onToggle: () => void;
}) {
  const done = days.filter(d => progress.days[d.day]?.completed).length;
  const ink = unit.unit === 4 ? '#ffffff' : '#0b2410';
  return (
    <div className="rounded-2xl" style={{ background: unit.main, boxShadow: `0 5px 0 ${unit.edge}` }}>
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <div className="flex-1 min-w-0">
          <div className="text-[12px] font-black uppercase tracking-[0.2em]" style={{ color: ink }}>{unit.name}</div>
          <div className="text-lg font-black leading-tight" style={{ color: ink }}>{unit.sub}</div>
        </div>
        <div className="rounded-full border-2 border-white/30 bg-white/25 px-3 py-1 text-xs font-black whitespace-nowrap" style={{ color: ink }}>
          {done}/{days.length} days
        </div>
        <button
          onClick={() => { sfxClick(); onToggle(); }}
          className="flex items-center gap-1.5 rounded-xl border-2 border-white/30 bg-white/25 px-3 py-2 text-xs font-black uppercase tracking-wide transition-colors hover:bg-white/40" style={{ color: ink }}
        >
          <BookOpen size={14} /> Guidebook
          <ChevronDown size={14} className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </div>
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="mx-3 mb-3 space-y-2.5 rounded-xl border-2 border-white/15 bg-black/25 p-3">
              {days.map(d => (
                <div key={d.day} className="flex items-baseline gap-3" style={{ color: ink }}>
                  <span className="rounded-md bg-white/20 px-2 py-0.5 text-xs font-black whitespace-nowrap">DAY {d.day}</span>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold leading-snug"><RichText text={d.title} /></div>
                    <div className="text-[12px] font-bold" style={{ color: ink }}>{d.domains.join(' · ')}</div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------- path node ----------
function PathNode({ day, unit, index, globalIndex, state, quizBest, isBoss, lessonsDone, open, onToggle, onOpenDay }: {
  day: Day; unit: UnitTheme; index: number; globalIndex: number; state: NodeState;
  quizBest: number; isBoss: boolean; lessonsDone: number;
  open: boolean; onToggle: () => void; onOpenDay: (day: number) => void;
}) {
  const sign = unit.unit % 2 === 0 ? -1 : 1;
  const offset = clamp(sign * Math.sin(index * 1.1) * 90, -110, 110);
  const size = isBoss ? 84 : 68;
  const total = Math.max(day.modules.length, 1);
  const pct = state === 'completed' ? 100 : Math.round((lessonsDone / total) * 100);

  const face: CSSProperties =
    state === 'locked'
      ? { background: 'var(--surface-elevated)', border: '2px solid var(--stroke)' }
      : state === 'active'
        ? { background: unit.main, border: '2px solid rgba(255,255,255,0.25)' }
        : isBoss
          ? { background: 'linear-gradient(160deg, var(--color-crimson-bright), var(--color-crimson-edge))', border: '2px solid var(--color-duo-gold)' }
          : { background: unit.main, border: '2px solid rgba(255,255,255,0.2)' };

  const nodeVars = {
    ...face,
    ...(state !== 'locked' ? { '--node-edge': unit.edge } : {}),
    ...(state === 'active' ? { '--node-glow': unit.glow, '--glow-green': unit.glow } : {}),
  } as CSSProperties;

  const icon =
    state === 'locked' ? (
      <Lock size={isBoss ? 26 : 22} className="text-text-low" />
    ) : state === 'active' ? (
      <Zap size={isBoss ? 30 : 24} className="text-white" fill="rgba(255,255,255,0.9)" />
    ) : isBoss ? (
      <Trophy size={30} style={{ color: 'var(--color-duo-gold)' }} fill="rgba(255,200,0,0.35)" />
    ) : (
      <Crown size={24} style={{ color: 'var(--color-duo-gold)' }} fill="rgba(255,200,0,0.35)" />
    );

  return (
    <motion.div
      initial={{ opacity: 0.6, scale: 0.5, x: offset }}
      animate={{ opacity: 1, scale: 1, x: offset }}
      transition={{ delay: Math.min(globalIndex * 0.03, 0.5), type: 'spring', stiffness: 260, damping: 20 }}
      className={`group relative flex flex-col items-center ${open ? 'z-30' : ''}`}
    >
      {/* START bubble above the active node */}
      {state === 'active' && (
        <div className="bob pointer-events-none absolute -top-11 left-1/2 z-20 -translate-x-1/2">
          <div
            className="relative rounded-xl bg-white px-3 py-1 text-xs font-black tracking-widest"
            style={{ color: '#0b2410', boxShadow: '0 3px 0 rgba(0,0,0,0.3)' }}
          >
            START
            <div className="absolute -mt-1.5 left-1/2 top-full h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-white" />
          </div>
        </div>
      )}

      {/* always-visible preview for locked days (never hidden content) */}
      {state === 'locked' && (
        <div className='mt-2 max-w-[9rem] text-center'>
          <div className='text-[12px] font-black uppercase tracking-widest text-text-low'>Day {day.day} · Locked</div>
          <div className='text-[12px] font-bold leading-snug text-text-mid line-clamp-2'><RichText text={day.title} /></div>
        </div>
      )}
      <button
        aria-disabled={state === 'locked'}
        onClick={() => { if (state === 'locked') return; sfxClick(); onToggle(); }}
        className={`node3d grid place-items-center outline-none ${state === 'locked' ? 'cursor-not-allowed' : 'cursor-pointer'} ${state === 'active' ? 'pulse-ring' : ''}`}
        style={{ width: size, height: size, ...nodeVars }}
      >
        {icon}
      </button>

      {state === 'completed' && quizBest > 0 && (
        <div className="pill mt-2" style={{ color: quizBest >= 90 ? 'var(--color-duo-gold)' : 'var(--text-mid)' }}>
          {quizBest}%
        </div>
      )}
      {isBoss && (
        <div className="mt-1 text-[12px] font-black uppercase tracking-[0.25em]" style={{ color: 'var(--color-duo-gold)' }}>
          Boss Exam
        </div>
      )}

      {/* popover for unlocked (active / completed) days */}
      <AnimatePresence>
        {open && state !== 'locked' && (
          <motion.div
            key="pop"
            initial={{ opacity: 0.6, y: -6, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 380, damping: 26 }}
            className="absolute left-1/2 top-full z-30 mt-2 w-64 -translate-x-1/2"
          >
            <Card3D className="bg-surface-raised p-4">
              <div className="text-[12px] font-black uppercase tracking-widest text-text-low">
                Day {day.day} · {state === 'active' ? 'Up Next' : 'Completed'}
              </div>
              <div className="mt-0.5 text-base font-black leading-snug text-text-hi">
                <RichText text={day.title} />
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {day.domains.slice(0, 3).map(dm => (
                  <span key={dm} className="pill !px-2 !text-[12px]"><RichText text={dm} /></span>
                ))}
              </div>
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between text-[12px] font-black uppercase tracking-wider text-text-mid">
                  <span>Lessons</span><span>{lessonsDone}/{total}</span>
                </div>
                <ChunkyProgress value={pct} color={unit.main} />
              </div>
              <Btn3D
                variant={state === 'active' ? 'green' : 'blue'}
                size="md"
                className="mt-4 w-full"
                onClick={() => { sfxClick(); onOpenDay(day.day); }}
              >
                {state === 'active'
                  ? <><Zap size={15} fill="currentColor" /> Start +50 XP</>
                  : <><RotateCcw size={15} /> Review Day</>}
              </Btn3D>
            </Card3D>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ---------- main dashboard ----------
export default function Dashboard({ days, progress, onOpenDay, onOpenDrill, onOpenExam, onOpenSettings }: {
  days: Day[]; progress: Progress;
  onOpenDay: (day: number) => void; onOpenDrill: () => void; onOpenExam: () => void; onOpenSettings: () => void;
}) {
  const vmCfg = useVmSettings();
  const [openGuides, setOpenGuides] = useState<Record<number, boolean>>({});
  const [openDay, setOpenDay] = useState<number | null>(null);

  const unlocked = (day: number) => progress.settings.unlockAll || day === 1 || !!progress.days[day - 1]?.completed;
  const stateOf = (day: number): NodeState =>
    progress.days[day]?.completed ? 'completed' : unlocked(day) ? 'active' : 'locked';

  const ready = readiness(progress);
  const streak = streakCount(progress);
  const completedCount = days.filter(d => progress.days[d.day]?.completed).length;

  // weak domains -> weakest days -> starter
  const weakDomains = Object.entries(progress.domainScores)
    .filter(([, v]) => v.total > 0)
    .map(([name, v]) => ({ name, ratio: v.ok / v.total }))
    .sort((a, b) => a.ratio - b.ratio)
    .slice(0, 4);

  const weakestDays = days
    .filter(d => progress.days[d.day]?.completed)
    .sort((a, b) => (progress.days[a.day]?.quizBest ?? 0) - (progress.days[b.day]?.quizBest ?? 0))
    .slice(0, 3);

  const quests = [
    { icon: CalendarCheck, label: 'Complete 1 Day Quiz', cur: progress.stats.quizzesPassedToday, goal: 1, xp: 20, color: 'var(--color-duo-green)' },
    { icon: Wrench, label: 'Solve 2 Labs', cur: progress.stats.labsSolvedToday, goal: 2, xp: 30, color: 'var(--color-duo-blue)' },
    { icon: EyeOff, label: 'Zero-Hint Lab Clear', cur: progress.stats.zeroHintLabsToday, goal: 1, xp: 50, color: 'var(--color-duo-gold)' },
  ];

  let globalIndex = 0;

  return (
    <div className="h-full overflow-y-auto">
      {/* click-away layer closes any open popover */}
      {openDay !== null && <div className="fixed inset-0 z-20" onClick={() => setOpenDay(null)} aria-hidden="true" />}

      <div className="mx-auto flex max-w-6xl flex-col items-stretch gap-8 px-4 py-6 sm:px-6 xl:flex-row">
        {/* ================= LEFT: winding path ================= */}
        <main className="min-w-0 flex-1">
          <header className="mb-8">
            <h1 className="text-3xl font-black tracking-tight text-text-hi">
              Your <span style={{ color: 'var(--color-duo-green)' }}>Learning Path</span>
            </h1>
            <p className="mt-1 text-sm text-text-mid">
              <RichText text={`EX200 · RHEL 10 — **${completedCount}/20 days** conquered. Keep the flame alive!`} />
            </p>
          </header>

          {UNITS.map(unit => {
            const unitDays = days.filter(d => unitOfDay(d.day).unit === unit.unit);
            if (unitDays.length === 0) return null;
            return (
              <section key={unit.unit} className="mb-12">
                <UnitBanner
                  unit={unit}
                  days={unitDays}
                  progress={progress}
                  expanded={!!openGuides[unit.unit]}
                  onToggle={() => setOpenGuides(g => ({ ...g, [unit.unit]: !g[unit.unit] }))}
                />
                <div className="relative mx-auto max-w-[560px] pb-2 pt-10">
                  {/* dashed trail connecting the nodes */}
                  <div
                    aria-hidden="true"
                    className="absolute bottom-6 left-1/2 top-10 -translate-x-1/2 border-l-2 border-dashed"
                    style={{ borderColor: unit.edge, opacity: 0.28 }}
                  />
                  {unitDays.map((d, i) => {
                    const state = stateOf(d.day);
                    const g = globalIndex++;
                    return (
                      <div key={d.day} className="relative flex h-28 items-center justify-center">
                        <PathNode
                          day={d}
                          unit={unit}
                          index={i}
                          globalIndex={g}
                          state={state}
                          quizBest={progress.days[d.day]?.quizBest ?? 0}
                          isBoss={d.day === 20}
                          lessonsDone={lessonsTouched(progress, d)}
                          open={openDay === d.day}
                          onToggle={() => setOpenDay(cur => (cur === d.day ? null : d.day))}
                          onOpenDay={onOpenDay}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
          <footer className="mt-8 border-t border-stroke pt-4 pb-6 text-xs text-text-low leading-relaxed space-y-1">
            <div>
              <strong>Disclaimer:</strong> RHCSA Forge is an independent, unofficial study project and is not affiliated with, endorsed by, or sponsored by Red Hat, Inc. Red Hat®, RHEL®, RHCSA®, and EX200 are trademarks of Red Hat, Inc.
            </div>
            <div>
              All labs and mock exams are original educational practice exercises (not official exam questions or dumps) and do not guarantee passing the official exam. In Live VM mode, commands run directly on your configured hosts — snapshot lab VMs before testing.
            </div>
          </footer>
        </main>

        {/* ================= RIGHT: sticky sidebar ================= */}
        <aside className="w-full shrink-0 self-start space-y-4 xl:sticky xl:top-0 xl:w-[320px]">
          {/* stats */}
          <Card3D className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Flame size={30} style={{ color: '#ff9600' }} fill="rgba(255,150,0,0.35)" />
                <div>
                  <div className="text-xl font-black leading-none" style={{ color: 'var(--color-duo-gold)' }}>{streak}</div>
                  <div className="text-xs text-text-mid">day streak</div>
                </div>
              </div>
              <div className="pill" style={{ color: 'var(--color-duo-gold)', borderColor: 'var(--color-duo-gold-edge)' }}>
                <Zap size={12} fill="currentColor" /> {progress.xp} XP
              </div>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <ReadinessGauge value={ready} />
              <div className="min-w-0">
                <div className="text-xs font-black uppercase tracking-wider text-text-hi">Exam Readiness</div>
                <div className="mt-1 text-xs leading-relaxed text-text-low">
                  <RichText text="Days done × 80% + quiz average × 20%. Pass mark: **210/300**." />
                </div>
              </div>
            </div>
          </Card3D>

          {/* daily quests */}
          <Card3D className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-black uppercase tracking-wider text-text-hi">Daily Quests</span>
              <span className="text-[12px] font-black uppercase tracking-widest text-text-low">Resets daily</span>
            </div>
            <div className="space-y-3.5">
              {quests.map(q => {
                const done = q.cur >= q.goal;
                return (
                  <div key={q.label} className="flex items-center gap-3">
                    <div
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border-2"
                      style={done
                        ? { background: 'rgba(88,204,2,0.18)', borderColor: 'var(--color-duo-green-edge)', color: 'var(--color-duo-green)' }
                        : { background: 'var(--surface)', borderColor: 'var(--stroke)', color: 'var(--text-mid)' }}
                    >
                      {done ? <Flame size={17} /> : <q.icon size={17} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-extrabold text-text-hi"><RichText text={q.label} /></span>
                        <span className="text-xs font-black whitespace-nowrap" style={{ color: 'var(--color-duo-gold)' }}>+{q.xp} XP</span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <ChunkyProgress value={(q.cur / q.goal) * 100} color={q.color} className="flex-1" />
                        <span className="text-[12px] font-black text-text-low">{q.cur}/{q.goal}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card3D>

          {/* VM backend mode selector */}
          <Card3D className="space-y-2.5 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-text-hi flex items-center gap-1.5">
                <Server size={14} style={{ color: vmCfg.executionMode === 'ssh' ? 'var(--color-duo-green)' : 'var(--color-duo-blue)' }} />
                Lab Environment
              </span>
              <span className="text-[11px] font-mono text-text-low">
                {vmCfg.executionMode === 'ssh' ? 'SSH VMs' : 'Web Sim'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border-2 border-stroke bg-surface p-1">
              <button
                type="button"
                onClick={() => { sfxClick(); vmCfg.setExecutionMode('sim'); }}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-extrabold transition-colors ${
                  vmCfg.executionMode === 'sim'
                    ? 'bg-[#1cb0f6] text-[#06202e]'
                    : 'text-text-mid hover:text-text-hi'
                }`}
              >
                <Monitor size={13} /> Web Sim
              </button>
              <button
                type="button"
                onClick={() => { sfxClick(); vmCfg.setExecutionMode('ssh'); }}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-extrabold transition-colors ${
                  vmCfg.executionMode === 'ssh'
                    ? 'bg-[#58cc02] text-[#0b2410]'
                    : 'text-text-mid hover:text-text-hi'
                }`}
              >
                <Server size={13} /> Live VMs
              </button>
            </div>
            {vmCfg.executionMode === 'ssh' && (
              <div className="flex flex-wrap gap-1.5">
                {vmCfg.vmNodes.map(n => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => { sfxClick(); vmCfg.setActiveNodeId(n.id); }}
                    className={`font-mono text-[11px] px-2 py-0.5 rounded-full border transition-colors ${
                      n.id === vmCfg.activeNodeId
                        ? 'border-[#58cc02] bg-[#58cc02]/15 text-[#58cc02] font-bold'
                        : 'border-stroke text-text-low hover:text-text-hi'
                    }`}
                  >
                    {n.label} ({n.sshTarget || '?'})
                  </button>
                ))}
              </div>
            )}
            <Btn3D variant="slate" size="sm" className="w-full" onClick={() => { sfxClick(); onOpenSettings(); }}>
              <Settings size={13} /> Configure SSH VMs
            </Btn3D>
          </Card3D>

          {/* quick launch */}
          <Card3D className="space-y-2.5 p-4">
            <Btn3D variant="gold" size="md" className="w-full" onClick={() => { sfxClick(); onOpenDrill(); }}>
              <Zap size={16} fill="currentColor" /> Rapid-Fire Drill
            </Btn3D>
            <Btn3D variant="crimson" size="md" className="w-full" onClick={() => { sfxClick(); onOpenExam(); }}>
              <GraduationCap size={16} /> Full EX200 Mock — Day 20
            </Btn3D>
            <Btn3D variant="slate" size="sm" className="w-full" onClick={() => { sfxClick(); onOpenSettings(); }}>
              <Settings size={14} /> Settings
            </Btn3D>
          </Card3D>

          {/* weak domains / weakest days / starter */}
          {weakDomains.length > 0 ? (
            <Card3D className="p-4">
              <div className="mb-1 flex items-center gap-2">
                <Target size={16} style={{ color: 'var(--color-crimson-bright)' }} />
                <span className="text-sm font-black uppercase tracking-wider text-text-hi">Weak Domains</span>
              </div>
              <p className="mb-3 text-xs text-text-mid"><RichText text="Grind these in the **Rapid-Fire Drill**." /></p>
              <div className="space-y-2.5">
                {weakDomains.map(w => (
                  <div key={w.name}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-mono text-xs font-bold text-text-hi"><RichText text={w.name} /></span>
                      <span
                        className="text-xs font-black"
                        style={{ color: w.ratio < 0.7 ? 'var(--color-crimson-bright)' : 'var(--color-duo-gold)' }}
                      >
                        {Math.round(w.ratio * 100)}%
                      </span>
                    </div>
                    <ChunkyProgress
                      value={w.ratio * 100}
                      color={w.ratio < 0.7 ? 'var(--color-crimson)' : 'var(--color-duo-gold)'}
                      className="mt-1"
                    />
                  </div>
                ))}
              </div>
            </Card3D>
          ) : weakestDays.length > 0 ? (
            <Card3D className="p-4">
              <div className="mb-3 flex items-center gap-2">
                <Target size={16} style={{ color: 'var(--color-duo-gold)' }} />
                <span className="text-sm font-black uppercase tracking-wider text-text-hi">Weakest Days</span>
              </div>
              <div className="space-y-2">
                {weakestDays.map(d => {
                  const best = progress.days[d.day]?.quizBest ?? 0;
                  return (
                    <div key={d.day} className="flex items-center justify-between gap-3 rounded-xl border-2 border-stroke bg-surface p-2.5">
                      <div className="min-w-0">
                        <span className="text-[12px] font-black uppercase tracking-widest text-text-low">Day {d.day}</span>
                        <div className="truncate text-sm font-extrabold text-text-hi"><RichText text={d.title} /></div>
                      </div>
                      <span className="pill" style={{ color: best >= 90 ? 'var(--color-duo-green)' : 'var(--color-duo-gold)' }}>
                        {best}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card3D>
          ) : (
            <Card3D className="p-4 text-center">
              <Sparkles size={26} className="mx-auto" style={{ color: 'var(--color-duo-gold)' }} />
              <div className="mt-2 text-sm font-black text-text-hi">Your journey begins!</div>
              <p className="mt-1 text-xs leading-relaxed text-text-mid">
                <RichText text="Finish your first day and this card fills with your personal **weak spots** to crush." />
              </p>
            </Card3D>
          )}
        </aside>
      </div>
    </div>
  );
}
