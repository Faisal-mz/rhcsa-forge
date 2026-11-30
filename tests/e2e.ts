// End-to-end journey: solve representative tasks by actually typing commands
// into the simulated shell, then run the platform graders. Reference solutions
// are executed through the REAL shell for every sampled day.
import { freshVM, cloneVM, simulateReboot } from '../src/engine/virtualSystem';
import { execLine, emptyCtx } from '../src/engine/commandParser';
import { RNG } from '../src/engine/rng';
import { DAYS, generateDayQuiz } from '../src/data/curriculum';
import { MAN_PAGES } from '../src/data/manPages';

let failures = 0;
function t(label: string, cond: boolean, extra?: string) {
  if (cond) console.log(`  ✔ ${label}`);
  else { console.log(`  ✘ ${label}${extra ? ' — ' + extra : ''}`); failures++; }
}

function solveByRef(dayIdx: number, builderIdx: number): { id: string; ok: boolean; msgs: string[] } {
  const day = DAYS[dayIdx];
  const task = day.builders[builderIdx](new RNG(31337));
  const vm = freshVM(new RNG(555));
  task.setup?.(vm);
  const ctx = emptyCtx('root');
  for (const line of task.solution.split(/&&|\n/).map(s => s.trim()).filter(Boolean)) {
    const r = execLine(vm, line, ctx);
    if (r.stderr.length) console.log(`      [stderr on '${line}'] ${r.stderr.join(' | ')}`);
  }
  const post = cloneVM(vm);
  simulateReboot(post);
  const r = task.check(cloneVM(vm), post);
  return { id: `${day.day}/${task.id}`, ok: r.functionOk && r.persistOk, msgs: r.messages };
}

// run EVERY builder's reference solution through the real shell
let solvedCount = 0, total = 0;
const bad: string[] = [];
DAYS.forEach((day, di) => {
  for (let bi = 0; bi < day.builders.length; bi++) {    total++;
    const res = solveByRef(di, bi);
    if (res.ok) solvedCount++; else { bad.push(res.id + ': ' + res.msgs.join('; ')); console.log(`      → ${res.id} ref: ${day.builders[bi](new RNG(31337)).solution}`); }
  }
});
t(`reference solutions achieve full credit (${solvedCount}/${total})`, solvedCount === total, bad.join(' || '));

// man pages sanity
t('man library has 15+ entries', Object.keys(MAN_PAGES).length >= 15);

console.log(failures === 0 ? '\nE2E JOURNEY PASSED ✔' : `\n${failures} E2E FAILURES ✘`);
process.exit(failures === 0 ? 0 : 1);
