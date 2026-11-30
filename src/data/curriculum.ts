// Curriculum registry + quiz assembly (80% current day, 20% spiral review)
import type { Day, QuizTask, TaskBuilder } from '../types';
import { RNG } from '../engine/rng';
import { day01 } from './days/day01';
import { day02 } from './days/day02';
import { day03 } from './days/day03';
import { day04 } from './days/day04';
import { day05 } from './days/day05';
import { day06 } from './days/day06';
import { day07 } from './days/day07';
import { day08 } from './days/day08';
import { day09 } from './days/day09';
import { day10 } from './days/day10';
import { day11 } from './days/day11';
import { day12 } from './days/day12';
import { day13 } from './days/day13';
import { day14 } from './days/day14';
import { day15 } from './days/day15';
import { day16 } from './days/day16';
import { day17 } from './days/day17';
import { day18 } from './days/day18';
import { day19 } from './days/day19';
import { day20 } from './days/day20';

export const DAYS: Day[] = [
  day01, day02, day03, day04, day05, day06, day07, day08, day09, day10,
  day11, day12, day13, day14, day15, day16, day17, day18, day19, day20,
];

export function getDay(n: number): Day { return DAYS[n - 1]; }

/** Spiral-review quiz assembly: ~80% current-day tasks + ~20% procedurally generated review from earlier days. */
export function generateDayQuiz(day: Day, rng: RNG): QuizTask[] {
  if (day.day === 20) return rng.shuffle(day.builders).map(b => b(rng)); // full capstone: all builders
  const currentCount = day.day === 1 ? 6 : Math.max(6, (day.quizCount ?? 8));
  const reviewCount = day.day <= 2 ? 0 : Math.max(2, Math.round(currentCount * 0.25));

  const current: QuizTask[] = rng.shuffle(day.builders).slice(0, currentCount).map(b => b(rng));
  const review: QuizTask[] = [];
  if (reviewCount > 0) {
    const priorDays = DAYS.slice(0, Math.min(day.day - 1, 19));
    const pool: TaskBuilder[] = [];
    // round-robin across prior days so review coverage rotates
    for (let i = 0; i < priorDays.length; i++) pool.push(priorDays[i].builders[(day.day * 7 + i * 3) % priorDays[i].builders.length]);
    const picked = rng.shuffle(pool).slice(0, reviewCount);
    for (const b of picked) review.push(b(rng));
  }
  return rng.shuffle([...current, ...review]);
}
