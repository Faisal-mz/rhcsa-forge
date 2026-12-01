// ============================================================
// RHCSA Forge — Shared domain types
// ============================================================

// ---------- Slides ----------
export type SlideBlock =
  | { kind: 'title'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'code'; code: string }                      // plain monospace block
  | { kind: 'syntax'; segments: SyntaxSeg[] }           // color-coded command anatomy
  | { kind: 'callout'; variant: 'trap' | 'persist' | 'tip'; text: string }
  | { kind: 'table'; headers: string[]; rows: string[][] };

export interface SyntaxSeg { text: string; role: 'cmd' | 'flag' | 'arg' | 'op' | 'plain' | 'comment'; }

export interface Slide {
  title: string;
  blocks: SlideBlock[];
}

// ---------- Worked Examples ----------
export interface ExampleStep {
  cmd: string;
  output: string;            // realistic RHEL 10 stdout/stderr
  note?: string;             // line-by-line explanation
}
export interface WorkedExample {
  title: string;
  steps: ExampleStep[];
  configTab?: { label: string; path: string; content: string };
}

// ---------- Labs (Stage 3) ----------
export interface CheckResult {
  functionOk: boolean;      // did the immediate action work?
  persistOk: boolean;       // will it survive reboot?
  messages: string[];       // human feedback lines
}
export interface LabExercise {
  id: string;
  prompt: string;
  hint1: string;  // nudge
  hint2: string;  // man-page / flag clue
  hint3: string;  // reveal command
  solution: string;        // reference solution commands (shown post-hoc)
  setup?: (vm: import('./engine/virtualSystem').RhelVM) => void;  // pre-lab state
  configFiles?: { path: string; content: string }[];              // pre-opened for editor
  check: (vm: import('./engine/virtualSystem').RhelVM) => CheckResult;
}

// ---------- Quick Warm-Ups (Stage 3) ----------
export type WarmupKind = 'build' | 'chain' | 'missing' | 'mistake';

/** A concrete pre-lab mini-drill using REAL commands/flags/paths (never generic placeholders). */
export interface Warmup {
  id: string;
  kind: WarmupKind;
  /** task question shown to the learner (plain English, concrete) */
  prompt: string;
  /** for 'build' / 'chain': the tiles (correct ones first, distractors interleaved later) */
  tiles?: string[];
  /** for 'build' / 'chain': ordered correct answers (subset of tiles) */
  answer?: string[];
  /** for 'mistake': the exact faulty LINE inside badCmd that the learner must pick */
  answerLine?: string;
  /** extra decoy tiles only shown as distractors */
  distractors?: string[];
  /** for 'missing': the full command with [ ___ ] marking the blank */
  broken?: string;
  /** for 'missing': choices for the blank; answer is the correct one (put first) */
  options?: string[];
  /** for 'mistake': the wrong command line */
  badCmd?: string;
  /** short plain-English explanation shown after answering */
  explain: string;
}

export interface Module {
  id: string;
  title: string;
  slides: Slide[];          // 1–2 per concept block
  examples: WorkedExample[];
  labs: LabExercise[];      // 2–3 hands-on tasks
  /** 3–4 concrete warm-up drills per module (Stage 3, between Examples and Labs) */
  warmups?: Warmup[];
}

export type TaskBuilder = (rng: import('./engine/rng').RNG) => QuizTask;

export interface Day {
  day: number;
  title: string;
  domains: string[];        // EX200 objective domains covered
  modules: Module[];
  /** individual procedural task generators for this day's objectives */
  builders: TaskBuilder[];
  /** how many tasks the day quiz draws from this day's builders (default 8) */
  quizCount?: number;
}

// ---------- Quiz tasks ----------
export interface QuizTask {
  id: string;
  title: string;
  prompt: string;
  points: number;
  domain: string;
  hints: string[];
  solution: string;          // reference commands
  configFiles?: { path: string; content: string }[];
  setup?: (vm: import('./engine/virtualSystem').RhelVM) => void;
  /** pre = state before reboot; post = state after simulateReboot(pre) */
  check: (pre: import('./engine/virtualSystem').RhelVM, post: import('./engine/virtualSystem').RhelVM) => CheckResult;
}

// ---------- Grading ----------
export interface TaskGrade {
  taskId: string;
  title: string;
  points: number;
  earned: number;
  functionOk: boolean;
  persistOk: boolean;
  messages: string[];
}
export interface QuizReport {
  total: number;
  earned: number;
  percent: number;
  passed: boolean;
  grades: TaskGrade[];
}
