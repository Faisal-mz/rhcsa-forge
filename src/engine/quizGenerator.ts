// ============================================================
// Procedural quiz generation framework
// ============================================================
import type { QuizTask, QuizReport, TaskGrade, CheckResult } from '../types';
import type { RhelVM } from './virtualSystem';
import { cloneVM, simulateReboot } from './virtualSystem';
import { RNG } from './rng';

export function gradeQuizWithSnapshots(tasks: QuizTask[], preVm: RhelVM, postVm: RhelVM, strict = false): QuizReport {
  const grades: TaskGrade[] = [];
  for (const t of tasks) {
    const pre = cloneVM(preVm);
    const post = cloneVM(postVm);
    let res: CheckResult;
    try {
      res = t.check(pre, post);
    } catch (e) {
      res = { functionOk: false, persistOk: false, messages: [`grader error: ${(e as Error).message}`] };
    }
    const earned = res.functionOk && res.persistOk ? t.points : 0;
    grades.push({ taskId: t.id, title: t.title, points: t.points, earned, functionOk: res.functionOk, persistOk: res.persistOk, messages: res.messages });
  }
  const total = tasks.reduce((n, t) => n + t.points, 0);
  const earned = grades.reduce((n, g) => n + g.earned, 0);
  const percent = total ? Math.round((earned / total) * 100) : 0;
  return { total, earned, percent, passed: strict ? percent === 100 : percent >= 90, grades };
}

export function gradeQuiz(tasks: QuizTask[], vm: RhelVM, strict = false): QuizReport {
  const post = cloneVM(vm);
  const report = simulateReboot(post);
  void report;
  return gradeQuizWithSnapshots(tasks, vm, post, strict);
}

// Spiral review: mix ~80% current day tasks with ~20% review tasks
export function mixTasks(rng: RNG, currentTasks: QuizTask[], reviewBuilders: ((r: RNG) => QuizTask)[]): QuizTask[] {
  const reviewCount = Math.max(2, Math.round(currentTasks.length * 0.25));
  const review = reviewBuilders.slice(0, reviewCount).map(b => b(rng));
  const curated = [...currentTasks, ...review];
  // shuffle deterministically but keep roughly current-day-first ordering
  return rng.shuffle(curated);
}

// ---------- assertion helper builders (shared across days) ----------
export function required(pass: boolean, okMsg: string, failMsg: string): string | null {
  return pass ? null : failMsg;
}
export function msgs(okOnes: string[], failOnes: string[]): string[] {
  return [...okOnes, ...failOnes];
}

// canonical "did they type the reference" quick check used by some generators:
export function normalizeCmd(line: string): string {
  return line.trim().replace(/\s+/g, ' ');
}

export { RNG };
