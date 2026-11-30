// Full integration test: all 20 days, all builders, all labs, quiz assembly
import { freshVM, simulateReboot, cloneVM } from '../src/engine/virtualSystem';
import { RNG } from '../src/engine/rng';
import { DAYS, generateDayQuiz } from '../src/data/curriculum';

let failures = 0;
const fail = (msg: string) => { console.log('  ✘ ' + msg); failures++; };

console.log(`Days loaded: ${DAYS.length}`);
if (DAYS.length !== 20) fail(`expected 20 days, got ${DAYS.length}`);

let totalBuilders = 0, totalLabs = 0, totalSlides = 0, totalExamples = 0;
DAYS.forEach(day => {
  if (!day.title || !day.modules.length) fail(`day ${day.day} malformed`);
  const bCount = day.builders.length;
  totalBuilders += bCount;
  if (bCount < 4) fail(`day ${day.day} only ${bCount} builders`);
  day.modules.forEach((m, i) => {
    if (m.slides.length < 1) fail(`day ${day.day} module ${m.id}: no slides`);
    if (day.day !== 20 && m.slides.length > 2) fail(`day ${day.day} module ${m.id}: ${m.slides.length} slides (>2)`);
    totalSlides += m.slides.length;
    totalExamples += m.examples.length;
    totalLabs += m.labs.length;
    m.labs.forEach(l => {
      const vm = freshVM(new RNG(day.day * 100 + i));
      try {
        l.setup?.(vm);
        const r = l.check(vm);
        if (typeof r.functionOk !== 'boolean') fail(`day ${day.day} lab ${l.id}: bad check result`);
      } catch (e) { fail(`day ${day.day} lab ${l.id}: ${(e as Error).message}`); }
    });
  });
  // builders: run twice with seeded rng + setup + reboot grading
  day.builders.forEach((b, j) => {
    try {
      const rng = new RNG(7000 + day.day * 10 + j);
      const t = b(rng);
      const t2 = b(new RNG(7000 + day.day * 10 + j));
      if (JSON.stringify(t) !== JSON.stringify(t2) && day.day < 20) fail(`day ${day.day} builder ${t.id}: not deterministic with same seed`);
      const vm = freshVM(rng);
      t.setup?.(vm);
      const pre = cloneVM(vm);
      const post = cloneVM(vm);
      simulateReboot(post);
      const r = t.check(pre, post);
      if (typeof r.functionOk !== 'boolean' || typeof r.persistOk !== 'boolean') fail(`day ${day.day} builder ${t.id}: bad check`);
      if (t.points <= 0) fail(`day ${day.day} builder ${t.id}: points`);
      if (day.day !== 20 && !t.hints.length) fail(`day ${day.day} builder ${t.id}: missing hints`);
      if (day.day === 20 && t.hints.length) fail(`day 20 builder ${t.id}: should have no hints`);
    } catch (e) { fail(`day ${day.day} builder #${j}: ${(e as Error).message}`); }
  });
  // quiz assembly
  try {
    const quiz = generateDayQuiz(day, new RNG(99));
    if (day.day === 20 && quiz.length !== 18) fail(`day 20 quiz: ${quiz.length} tasks, want 18`);
    if (day.day < 20 && quiz.length < 5) fail(`day ${day.day} quiz: only ${quiz.length} tasks`);
    const dupIds = new Set(quiz.map(t => t.id)).size !== quiz.length;
    if (dupIds) fail(`day ${day.day} quiz has duplicate ids`);
  } catch (e) { fail(`day ${day.day} quiz assembly: ${(e as Error).message}`); }
});

console.log(`Totals: slides=${totalSlides} examples=${totalExamples} labs=${totalLabs} builders=${totalBuilders}`);
console.log(failures === 0 ? 'ALL CURRICULUM INTEGRATION TESTS PASSED ✔' : `${failures} FAILURES ✘`);
process.exit(failures === 0 ? 0 : 1);
