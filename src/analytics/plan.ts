import { SKILLS, type Skill } from '../spec/schema.ts';
import { addDays } from './notebook.ts';
import type { OfficialScores } from './stats.ts';

/**
 * The study plan: three Pearson Scored Practice Tests — at the start, at the midpoint,
 * and in the final week — whose official scores calibrate the app's estimates.
 */
export const CHECKPOINTS = [
  { id: 'start', label: 'Start', advice: 'Take a Scored Practice Test in the first week, as a baseline.' },
  { id: 'midpoint', label: 'Midpoint', advice: 'Halfway to the test: check the trend and re-aim the drills.' },
  { id: 'final-week', label: 'Final week', advice: 'Seven days before the test: a last full rehearsal under exam conditions.' },
] as const;
export type CheckpointId = (typeof CHECKPOINTS)[number]['id'];

export interface StudyPlan {
  /** ISO dates (yyyy-mm-dd). */
  startDate: string | null;
  testDate: string | null;
  results: Partial<Record<CheckpointId, OfficialScores>>;
}

export const EMPTY_PLAN: StudyPlan = { startDate: null, testDate: null, results: {} };

/** The date each checkpoint falls on, once both plan dates are set. */
export function checkpointDates(plan: StudyPlan): Record<CheckpointId, string | null> {
  const { startDate, testDate } = plan;
  if (!startDate || !testDate || testDate < startDate) return { start: startDate, midpoint: null, 'final-week': null };
  const days = Math.round((Date.parse(testDate) - Date.parse(startDate)) / 86_400_000);
  const finalWeek = addDays(testDate, -7);
  return {
    start: startDate,
    midpoint: addDays(startDate, Math.floor(days / 2)),
    'final-week': finalWeek < startDate ? startDate : finalWeek,
  };
}

/** Every official result entered, oldest first. */
export function officialResults(plan: StudyPlan): OfficialScores[] {
  return CHECKPOINTS.flatMap((checkpoint) => plan.results[checkpoint.id] ?? []).toSorted((a, b) => a.date.localeCompare(b.date));
}

/** True for a whole-number PTE score on the 10–90 scale. */
export function validScore(value: number): boolean {
  return Number.isInteger(value) && value >= 10 && value <= 90;
}

export function validScores(scores: Partial<Record<Skill, number>>): scores is Record<Skill, number> {
  return SKILLS.every((skill) => scores[skill] !== undefined && validScore(scores[skill]));
}
