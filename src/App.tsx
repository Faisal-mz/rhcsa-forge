import { useEffect, useMemo, useState } from 'react';
import { Flame, Zap, Sun, Moon, Volume2, VolumeX, BookOpen, Settings as SettingsIcon, Server } from 'lucide-react';
import Dashboard from './components/Dashboard';
import DayWorkspace from './components/DayWorkspace';
import DrillTrainer from './components/DrillTrainer';
import MockExam from './components/MockExam';
import ManPageDrawer from './components/ManPageDrawer';
import SettingsModal from './components/SettingsModal';
import { VmContext } from './context/VmContext';
import { loadProgress, saveProgress, moduleProgress, dayProgress, streakCount, defaultProgress } from './store';
import type { Progress, DayProgress } from './store';
import { DAYS } from './data/curriculum';
import type { Day } from './types';
import { setSoundEnabled, sfxClick } from './utils/sound';
import HighlightExplainer from './components/HighlightExplainer';

type View = { t: 'dashboard' } | { t: 'day'; day: number } | { t: 'drill' } | { t: 'exam' };

export default function App() {
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  const [view, setView] = useState<View>({ t: 'dashboard' });
  const [manOpen, setManOpen] = useState(false);
  const [manCmd, setManCmd] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [nodePasswords, setNodePasswords] = useState<Record<string, string>>({});
  const [nodeJumpPasswords, setNodeJumpPasswords] = useState<Record<string, string>>({});

  useEffect(() => { saveProgress(progress); }, [progress]);

  useEffect(() => {
    document.documentElement.dataset.theme = progress.settings.theme;
  }, [progress.settings.theme]);

  useEffect(() => {
    setSoundEnabled(progress.settings.sound);
  }, [progress.settings.sound]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setManOpen(false); setSettingsOpen(false); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  function openMan(cmd?: string) { setManCmd(cmd); setManOpen(true); }

  function addXp(amount: number) {
    setProgress(p => ({ ...p, xp: p.xp + amount }));
  }

  // All days are freely accessible (beginner-friendly unlock-free path).
  const unlocked = (_day: number) => true;

  function bumpDay(dayNum: number, mutate: (d: DayProgress) => void): void {
    setProgress(p => {
      const next = { ...p, days: { ...p.days } };
      const d = { ...(next.days[dayNum] ?? { modules: {}, quizBest: 0, quizAttempts: 0, completed: false }) };
      d.modules = { ...d.modules };
      mutate(d);
      next.days[dayNum] = d;
      return next;
    });
  }

  function render() {
    if (view.t === 'dashboard') {
      return (
        <Dashboard
          days={DAYS}
          progress={progress}
          onOpenDay={day => { sfxClick(); setView({ t: 'day', day }); }}
          onOpenDrill={() => { sfxClick(); setView({ t: 'drill' }); }}
          onOpenExam={() => { sfxClick(); setView({ t: 'exam' }); }}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      );
    }
    if (view.t === 'drill') return <DrillTrainer days={DAYS} onBack={() => setView({ t: 'dashboard' })} />;
    if (view.t === 'exam') return <MockExam day={DAYS[19]} onBack={() => setView({ t: 'dashboard' })} />;
    const dayNum = view.day;
    if (!unlocked(dayNum)) return <Dashboard days={DAYS} progress={progress} onOpenDay={d => setView({ t: 'day', day: d })} onOpenDrill={() => setView({ t: 'drill' })} onOpenExam={() => setView({ t: 'exam' })} onOpenSettings={() => setSettingsOpen(true)} />;
    const day: Day = DAYS[dayNum - 1];
    const dp = dayProgress(progress, dayNum);
    const moduleProgressList = day.modules.map(m => moduleProgress(progress, dayNum, m.id));
    const allModulesDone = day.modules.every((m, i) => {
      const mp = moduleProgressList[i];
      return mp.slides && mp.examples && m.labs.every(l => mp.labs.includes(l.id));
    });
    return (
      <DayWorkspace
        key={dayNum}
        day={day}
        progress={moduleProgressList}
        quizBest={dp.quizBest}
        strictMode={progress.settings.strictMode}
        coach={progress.settings.openRouterKey ? { apiKey: progress.settings.openRouterKey, model: progress.settings.openRouterModel } : undefined}
        allModulesDone={allModulesDone}
        onExit={() => setView({ t: 'dashboard' })}
        onOpenMan={() => openMan()}
        onStageDone={(moduleId, stage) => {
          bumpDay(dayNum, d => {
            const m = { ...(d.modules[moduleId] ?? { slides: false, examples: false, labs: [] }) };
            const before = stage === 'slides' ? m.slides : stage === 'warmups' ? !!m.warmups : m.examples;
            if (stage === 'slides') m.slides = true;
            else if (stage === 'warmups') m.warmups = true;
            else m.examples = true;
            d.modules[moduleId] = m;
            if (!before) addXp(10);
          });
        }}
        onLabSolved={(moduleId, labId, hintsUsed) => {
          bumpDay(dayNum, d => {
            const m = { ...(d.modules[moduleId] ?? { slides: false, examples: false, labs: [] }) };
            if (!m.labs.includes(labId)) {
              m.labs = [...m.labs, labId];
              addXp(25);
            }
            d.modules[moduleId] = m;
          });
          setProgress(p => ({
            ...p,
            stats: {
              ...p.stats,
              labsSolvedToday: p.stats.labsSolvedToday + 1,
              zeroHintLabsToday: p.stats.zeroHintLabsToday + (hintsUsed === 0 ? 1 : 0),
            },
          }));
        }}
        onLabReset={(moduleId, labId) => {
          bumpDay(dayNum, d => {
            const m = d.modules[moduleId];
            if (m) {
              const before = m.labs.length;
              m.labs = m.labs.filter(id => id !== labId);
              if (m.labs.length !== before) {
                addXp(-25);
                setProgress(pp => ({
                  ...pp,
                  stats: { ...pp.stats, labsSolvedToday: Math.max(0, pp.stats.labsSolvedToday - 1) },
                }));
              }
              d.modules[moduleId] = { ...m, labs: m.labs };
            }
          });
        }}
        onQuizGraded={(percent, passed) => {
          const alreadyDone = !!progress.days[dayNum]?.completed;
          bumpDay(dayNum, d => {
            d.quizAttempts++;
            if (percent > d.quizBest) d.quizBest = percent;
            if (passed) d.completed = true;
          });
          if (passed && !alreadyDone) addXp(150);
          if (passed) {
            setProgress(p => ({ ...p, stats: { ...p.stats, quizzesPassedToday: p.stats.quizzesPassedToday + 1 } }));
          }
        }}
      />
    );
  }

  const streak = streakCount(progress);
  const sound = progress.settings.sound;
  const theme = progress.settings.theme;
  const activeNode = progress.settings.vmNodes.find(n => n.id === progress.settings.activeNodeId) ?? progress.settings.vmNodes[0];

  const vmCtxValue = useMemo(() => ({
    executionMode: progress.settings.executionMode,
    vmBridgeUrl: progress.settings.vmBridgeUrl,
    vmBridgeToken: progress.settings.vmBridgeToken,
    vmNodes: progress.settings.vmNodes,
    activeNodeId: progress.settings.activeNodeId,
    realRebootOnGrade: progress.settings.realRebootOnGrade,
    nodePasswords,
    nodeJumpPasswords,
    setNodePassword: (nodeId: string, password: string) =>
      setNodePasswords(prev => ({ ...prev, [nodeId]: password })),
    setNodeJumpPassword: (nodeId: string, password: string) =>
      setNodeJumpPasswords(prev => ({ ...prev, [nodeId]: password })),
    withNodePassword: (node: typeof progress.settings.vmNodes[number]) => ({
      ...node,
      password: nodePasswords[node.id] || '',
      jumpPassword: nodeJumpPasswords[node.id] || '',
    }),
    setExecutionMode: (mode: 'sim' | 'ssh') => setProgress(p => ({ ...p, settings: { ...p.settings, executionMode: mode } })),
    setActiveNodeId: (nodeId: string) => setProgress(p => ({ ...p, settings: { ...p.settings, activeNodeId: nodeId } })),
    openVmSettings: () => setSettingsOpen(true),
  }), [
    progress.settings.executionMode,
    progress.settings.vmBridgeUrl,
    progress.settings.vmBridgeToken,
    progress.settings.vmNodes,
    progress.settings.activeNodeId,
    progress.settings.realRebootOnGrade,
    nodePasswords,
    nodeJumpPasswords,
  ]);

  return (
    <VmContext.Provider value={vmCtxValue}>
      <div className="h-screen flex flex-col bg-surface text-text-hi font-display">
        <header className="flex items-center gap-2 sm:gap-3 px-3 sm:px-5 py-2.5 border-b-2 border-stroke bg-surface-raised shrink-0 min-w-0">
          <button onClick={() => { sfxClick(); setView({ t: 'dashboard' }); }} className="flex items-center gap-2 shrink-0 group">
            <div className="w-8 h-8 rounded-xl grid place-items-center text-white text-xs font-black shadow-[0_3px_0_#b80000] group-active:translate-y-[3px] group-active:shadow-none transition-transform"
              style={{ background: 'var(--color-crimson)' }}>RH</div>
            <span className="font-black tracking-tight text-base sm:text-lg text-text-hi hidden xs:block sm:block">RHCSA <span style={{ color: 'var(--color-crimson-bright)' }}>Forge</span></span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="hidden sm:inline-flex pill shrink-0 items-center gap-1.5 cursor-pointer hover:border-[#1cb0f6] transition-colors"
            style={progress.settings.executionMode === 'ssh' ? { borderColor: '#58cc02', color: '#58cc02' } : undefined}
            title="Switch between Web Simulator and Live SSH VMs"
          >
            {progress.settings.executionMode === 'ssh' ? (
              <><Server size={12} /> LIVE VM · {activeNode?.label} ({activeNode?.sshTarget})</>
            ) : (
              <><Server size={12} /> Web Sim · Connect VM</>
            )}
          </button>
        <div className="flex-1 min-w-2" />
        {/* streak + xp */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="pill" style={{ borderColor: '#e5a400' }} title="Consecutive days completed">
            <Flame size={13} style={{ color: '#ffc800' }} />
            <span style={{ color: '#ffc800' }}>{streak}</span>
          </div>
          <div className="pill" style={{ borderColor: '#1899d6' }} title="Total XP">
            <Zap size={13} style={{ color: '#1cb0f6' }} />
            <span style={{ color: '#1cb0f6' }}>{progress.xp} XP</span>
          </div>
        </div>
        {/* toggles — never clip: all shrink-0, icons only on narrow screens */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button onClick={() => setProgress(p => ({ ...defaultProgress(), ...p, settings: { ...p.settings, theme: theme === 'dark' ? 'light' : 'dark' } }))}
            className="p-2 rounded-xl border-2 border-stroke text-text-mid hover:bg-surface-hover hover:text-text-hi transition-colors shrink-0"
            title={theme === 'dark' ? 'Switch to Daylight mode' : 'Switch to Dark mode'}>
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button onClick={() => setProgress(p => ({ ...p, settings: { ...p.settings, sound: !p.settings.sound } }))}
            className="p-2 rounded-xl border-2 border-stroke text-text-mid hover:bg-surface-hover hover:text-text-hi transition-colors shrink-0"
            title={sound ? 'Mute sound effects' : 'Unmute sound effects'}>
            {sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
          <button onClick={() => openMan()} className="p-2 rounded-xl border-2 border-stroke text-text-mid hover:bg-surface-hover hover:text-text-hi transition-colors shrink-0" title="Offline man pages">
            <BookOpen size={15} />
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="sm:hidden p-2 rounded-xl border-2 border-stroke text-text-mid hover:bg-surface-hover hover:text-text-hi transition-colors shrink-0"
            style={progress.settings.executionMode === 'ssh' ? { borderColor: '#58cc02', color: '#58cc02' } : undefined}
            title="VM / SSH Connection Settings"
          >
            <Server size={15} />
          </button>
          <button onClick={() => setSettingsOpen(true)} className="p-2 rounded-xl border-2 border-stroke text-text-mid hover:bg-surface-hover hover:text-text-hi transition-colors shrink-0" title="Settings">
            <SettingsIcon size={15} />
          </button>
        </div>
      </header>
      <main className="flex-1 min-h-0 p-3 sm:p-4 max-w-[1500px] w-full mx-auto">{render()}</main>
      {manOpen && <ManPageDrawer initialCmd={manCmd} onClose={() => setManOpen(false)} />}
      {settingsOpen && <SettingsModal progress={progress} onChange={setProgress} onClose={() => setSettingsOpen(false)} />}
      <HighlightExplainer
        apiKey={progress.settings.openRouterKey || undefined}
        model={progress.settings.openRouterModel || undefined}
      />
    </div>
    </VmContext.Provider>
  );
}
