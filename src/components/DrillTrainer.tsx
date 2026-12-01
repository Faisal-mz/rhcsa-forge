import { useState, useRef } from 'react';
import { Zap, ChevronRight, RotateCcw, ArrowLeft } from 'lucide-react';
import type { Day, QuizTask, QuizReport } from '../types';
import TerminalLab, { type TerminalLabHandle } from './TerminalLab';
import { gradeQuiz } from '../engine/quizGenerator';
import { extractTaskPaths } from '../engine/vmAdapter';
import { RNG } from '../engine/rng';
import RichText from './RichText';
import { Btn3D, Card3D } from './ui';
import { sfxChime, sfxBuzz } from '../utils/sound';

export default function DrillTrainer({ days, onBack }: { days: Day[]; onBack: () => void }) {
  const [dayNum, setDayNum] = useState<number | null>(null);
  const [topic, setTopic] = useState('');
  const [tasks, setTasks] = useState<QuizTask[]>([]);
  const [idx, setIdx] = useState(0);
  const [report, setReport] = useState<QuizReport | null>(null);
  const [streak, setStreak] = useState(0);
  const [grading, setGrading] = useState(false);
  const [gradeErr, setGradeErr] = useState('');
  const labRef = useRef<TerminalLabHandle>(null);

  function next() {
    if (dayNum == null) return;
    const day = days.find(d => d.day === dayNum)!;
    const rng = new RNG();
    const fresh = rng.shuffle(day.builders).slice(0, 4).map(b => b(rng));
    const filtered = topic ? fresh.filter(t => (t.title + ' ' + t.domain).toLowerCase().includes(topic.toLowerCase())) : fresh;
    setTasks(filtered.length ? filtered : fresh);
    setIdx(0);
    setReport(null);
    setGradeErr('');
  }

  async function grade() {
    const handle = labRef.current;
    if (!handle || !tasks.length || grading) return;
    const task = tasks[idx];
    setGrading(true);
    setGradeErr('');
    try {
      const extraPaths = extractTaskPaths(task.setup, task.configFiles, [task.prompt, task.solution]);
      const vm = await handle.inspectVmForGrade(extraPaths);
      const r = gradeQuiz([task], vm, false);
      setReport(r);
      if (r.passed) { setStreak(s => s + 1); sfxChime(); } else { setStreak(0); sfxBuzz(); }
    } catch (e) {
      sfxBuzz();
      setGradeErr(e instanceof Error ? e.message : String(e));
    } finally {
      setGrading(false);
    }
  }

  if (dayNum == null) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          <Btn3D variant="slate" size="sm" onClick={onBack}><ArrowLeft size={13} /> back</Btn3D>
          <Zap size={20} style={{ color: 'var(--color-duo-gold)' }} />
          <h1 className="text-xl font-black text-text-hi">Rapid-Fire Weakness Trainer</h1>
        </div>
        <p className="text-sm text-text-mid mb-4 max-w-2xl">Pick a day/topic and grind infinite procedurally generated command/config challenges. Perfect for drilling SELinux, autofs, LVM — anything.</p>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
          {days.filter(d => d.day < 20).map(d => (
            <Card3D key={d.day} className="p-3 card3d-hover text-left">
              <button onClick={() => { setDayNum(d.day); next(); }} className="w-full text-left">
                <div className="font-mono text-[12px] text-text-low">DAY {d.day}</div>
                <div className="text-sm font-extrabold text-text-hi leading-snug">{d.title}</div>
                <div className="text-[12px] text-text-low mt-1">{d.domains.join(' · ')}</div>
              </button>
            </Card3D>
          ))}
        </div>
      </div>
    );
  }

  const day = days.find(d => d.day === dayNum)!;
  const task = tasks[idx];
  const g = report?.grades[0];
  const passed = g?.functionOk && g?.persistOk;

  return (
    <div className="h-full flex flex-col gap-2">
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        <Zap size={16} style={{ color: 'var(--color-duo-gold)' }} />
        <span className="font-extrabold text-text-hi text-sm">Drill: Day {day.day}</span>
        <span className="pill" style={{ borderColor: '#e5a400' }}>🔥 streak: {streak}</span>
        <div className="flex-1" />
        <input value={topic} onChange={e => setTopic(e.target.value)} placeholder="filter topics (e.g. selinux)"
          className="in-code px-2 py-1 text-xs text-text-hi outline-none w-44" />
        <Btn3D variant="slate" size="sm" onClick={next}><ChevronRight size={12} /> next task</Btn3D>
        <Btn3D variant="slate" size="sm" onClick={() => setDayNum(null)}>change day</Btn3D>
      </div>
      {task && (
        <>
          <Card3D className="p-3 shrink-0">
            <div className="text-sm font-extrabold text-text-hi">{task.title}</div>
            <div className="text-sm text-text-mid mt-1 leading-relaxed"><RichText text={task.prompt} /></div>
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <Btn3D variant="green" size="sm" disabled={grading} onClick={() => void grade()}>{grading ? 'Inspecting…' : 'Check Answer'}</Btn3D>
              <Btn3D variant="slate" size="sm" onClick={next}><RotateCcw size={12} /> new task</Btn3D>
              {gradeErr && <span className="text-xs font-bold text-[#ff4b4b]">✘ {gradeErr}</span>}
              {report && !gradeErr && (
                <span className={`text-xs font-bold ${passed ? 'text-[#58cc02]' : 'text-[#ff4b4b]'}`}>
                  {passed ? '✓ correct (functionality + persistence)' : `✘ ${g?.messages[0] ?? 'check the notes'}`}
                </span>
              )}
            </div>
            {report && !passed && (
              <div className="mt-2 text-xs font-mono in-code p-2 text-[#58cc02]/80">ref: {task.solution}</div>
            )}
          </Card3D>
          <div className="flex-1 min-h-0">
            <TerminalLab
              ref={labRef}
              setup={task.setup}
              configFiles={task.configFiles}
              resetKey={task.id + ':' + idx}
            />
          </div>
        </>
      )}
    </div>
  );
}
