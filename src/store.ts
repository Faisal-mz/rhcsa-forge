// Progress + settings persistence (localStorage) with export/import
import type { QuizReport } from './types';

export interface ModuleProgress { slides: boolean; examples: boolean; labs: string[]; warmups?: boolean; }
export interface DayProgress { modules: Record<string, ModuleProgress>; quizBest: number; quizAttempts: number; completed: boolean; }
export type ExecutionMode = 'sim' | 'ssh';
export interface VmNodeConfig {
  id: string;
  label: string;
  sshTarget: string;
  user?: string;
  jumpHost?: string;
  jumpViaExec?: boolean;
  port?: string;
  identityFile?: string;
  extraArgs?: string;
  useSudo?: boolean;
}

export interface Settings {
  strictMode: boolean; unlockAll: boolean; openRouterKey: string; openRouterModel: string; instructorMode: boolean;
  sound: boolean; theme: 'dark' | 'light';
  executionMode: ExecutionMode;
  vmBridgeUrl: string;
  vmBridgeToken: string;
  vmNodes: VmNodeConfig[];
  activeNodeId: string;
  realRebootOnGrade: boolean;
}

export function defaultVmNodes(): VmNodeConfig[] {
  return [
    { id: 'node1', label: 'node1', sshTarget: 'labA', user: '', jumpHost: '', port: '', identityFile: '', extraArgs: '', useSudo: false },
    { id: 'node2', label: 'node2', sshTarget: 'labB', user: '', jumpHost: '', port: '', identityFile: '', extraArgs: '', useSudo: false },
  ];
}
export interface Stats {
  questDate: string;          // yyyy-mm-dd the counters belong to
  quizzesPassedToday: number;
  labsSolvedToday: number;
  zeroHintLabsToday: number;
}
export interface Progress {
  days: Record<number, DayProgress>;
  settings: Settings;
  domainScores: Record<string, { ok: number; total: number }>;
  xp: number;
  stats: Stats;
  updatedAt: number;
}

const KEY = 'rhcsa-forge-v1';

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function defaultProgress(): Progress {
  return {
    days: {},
    settings: {
      strictMode: false, unlockAll: false, openRouterKey: '', openRouterModel: 'anthropic/claude-3.5-haiku', instructorMode: false,
      sound: true, theme: 'dark',
      executionMode: 'sim',
      vmBridgeUrl: 'http://127.0.0.1:8787',
      vmBridgeToken: '',
      vmNodes: defaultVmNodes(),
      activeNodeId: 'node1',
      realRebootOnGrade: false,
    },
    domainScores: {},
    xp: 0,
    stats: { questDate: today(), quizzesPassedToday: 0, labsSolvedToday: 0, zeroHintLabsToday: 0 },
    updatedAt: Date.now(),
  };
}

/** normalize settings so legacy exports/localStorage get valid VM node defaults */
function normalizeSettings(partial?: Partial<Settings>): Settings {
  const def = defaultProgress().settings;
  const merged = { ...def, ...(partial ?? {}) };
  if (!Array.isArray(merged.vmNodes) || merged.vmNodes.length === 0) {
    merged.vmNodes = defaultVmNodes();
  }
  if (!merged.vmNodes.some(n => n.id === merged.activeNodeId)) {
    merged.activeNodeId = merged.vmNodes[0].id;
  }
  return merged;
}

/** reset daily quest counters when the calendar day rolls over */
export function rollDailyStats(p: Progress): Progress {
  const t = today();
  if (p.stats.questDate !== t) {
    return { ...p, stats: { questDate: t, quizzesPassedToday: 0, labsSolvedToday: 0, zeroHintLabsToday: 0 } };
  }
  return p;
}

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultProgress();
    const p = JSON.parse(raw) as Progress;
    return rollDailyStats({ ...defaultProgress(), ...p, settings: normalizeSettings(p.settings), stats: { ...defaultProgress().stats, ...(p.stats ?? {}) } });
  } catch { return defaultProgress(); }
}

export function saveProgress(p: Progress): void {
  p.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* quota */ }
}

export function exportProgress(p: Progress): string {
  return JSON.stringify({ ...p, exportedAt: new Date().toISOString(), app: 'rhcsa-forge', version: 2 }, null, 2);
}

export function importProgress(json: string): Progress | null {
  try {
    const data = JSON.parse(json);
    if (data.app !== 'rhcsa-forge') return null;
    return rollDailyStats({
      ...defaultProgress(), ...data,
      settings: normalizeSettings(data.settings),
      stats: { ...defaultProgress().stats, ...(data.stats ?? {}) },
    });
  } catch { return null; }
}

export function dayProgress(p: Progress, day: number): DayProgress {
  return p.days[day] ?? { modules: {}, quizBest: 0, quizAttempts: 0, completed: false };
}

export function moduleProgress(p: Progress, day: number, moduleId: string): ModuleProgress {
  return dayProgress(p, day).modules[moduleId] ?? { slides: false, examples: false, labs: [], warmups: false };
}

/** consecutive completed days starting at Day 1 — the flame streak */
export function streakCount(p: Progress, totalDays = 20): number {
  let n = 0;
  for (let d = 1; d <= totalDays; d++) { if (p.days[d]?.completed) n++; else break; }
  return n;
}

// Overall exam readiness 0-100%: 80% weight on days completed, 20% on avg quiz score
export function readiness(p: Progress, totalDays = 20): number {
  let done = 0, scoreSum = 0, scored = 0;
  for (let d = 1; d <= totalDays; d++) {
    const dp = p.days[d];
    if (dp?.completed) { done++; scoreSum += dp.quizBest; scored++; }
  }
  const dayScore = (done / totalDays) * 80;
  const avg = scored ? scoreSum / scored : 0;
  return Math.round(dayScore + (avg / 100) * 20 * (done / totalDays)) || Math.round(dayScore);
}

export function recordQuizResult(p: Progress, day: number, report: QuizReport, domains: string[]): void {
  const dp = p.days[day] ?? { modules: {}, quizBest: 0, quizAttempts: 0, completed: false };
  dp.quizAttempts++;
  if (report.percent > dp.quizBest) dp.quizBest = report.percent;
  if (report.passed) dp.completed = true;
  p.days[day] = dp;
  for (const g of report.grades) {
    const task = domains.find(d => d);
    void task;
  }
  // domain tracking handled by caller passing task domains
}
