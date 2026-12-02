import type { AppConfig } from '../config.ts';
import { estimateSkills, type ItemResult, type SkillEstimates } from '../scoring/skills.ts';
import { SKILLS, type ItemTypeId, type Skill, type TraitId } from '../spec/schema.ts';

/**
 * Analytics over saved attempts. Pure: the screens load the attempts and pass them in.
 * Only the fields used here are required, so tests can build attempts by hand.
 */
export interface ScoredAttempt {
  itemId: string;
  type: ItemTypeId;
  at: string;
  score: number | null;
  max: number | null;
  traits?: Partial<Record<TraitId, { score: number; max: number }>>;
  runId?: number;
  position?: number;
}

interface Points {
  score: number;
  max: number;
}

const add = (a: Points, b: Points): Points => ({ score: a.score + b.score, max: a.max + b.max });
const share = (p: Points) => (p.max === 0 ? 0 : p.score / p.max);

function scored(attempt: ScoredAttempt): attempt is ScoredAttempt & { score: number; max: number } {
  return attempt.score !== null && attempt.max !== null && attempt.max > 0;
}

export interface TypeLog {
  type: ItemTypeId;
  attempts: number;
  points: Points;
  traits: Partial<Record<TraitId, Points>>;
}

/**
 * The error log: per item type, points earned of points available, overall and per
 * trait. Uses the newest `window` scored attempts of each type, so it follows progress.
 */
export function errorLog(attempts: readonly ScoredAttempt[], window = 20): TypeLog[] {
  const byType = new Map<ItemTypeId, (ScoredAttempt & Points)[]>();
  for (const attempt of attempts.filter(scored).toSorted((a, b) => b.at.localeCompare(a.at))) {
    const list = byType.get(attempt.type) ?? [];
    if (list.length < window) list.push(attempt);
    byType.set(attempt.type, list);
  }
  return [...byType].map(([type, list]) => {
    const traits: Partial<Record<TraitId, Points>> = {};
    for (const attempt of list) {
      for (const [trait, points] of Object.entries(attempt.traits ?? {}) as [TraitId, Points][]) {
        traits[trait] = add(traits[trait] ?? { score: 0, max: 0 }, points);
      }
    }
    return { type, attempts: list.length, points: list.reduce<Points>((sum, a) => add(sum, a), { score: 0, max: 0 }), traits };
  });
}

export interface Weakness {
  type: ItemTypeId;
  /** Null: the item type as a whole (types without traits, such as multiple choice). */
  trait: TraitId | null;
  points: Points;
  attempts: number;
}

/**
 * The weakest spots: each (item type, trait) pair, or the type as a whole when it has no
 * traits, ranked by the share of points earned, lowest first. Ties go to the pair with
 * more attempts behind it (more evidence).
 */
export function weakest(log: readonly TypeLog[], count = 5): Weakness[] {
  const rows = log.flatMap((entry): Weakness[] => {
    const traits = (Object.entries(entry.traits) as [TraitId, Points][]).filter(([, points]) => points.max > 0);
    if (traits.length === 0) return [{ type: entry.type, trait: null, points: entry.points, attempts: entry.attempts }];
    return traits.map(([trait, points]) => ({ type: entry.type, trait, points, attempts: entry.attempts }));
  });
  return rows.toSorted((a, b) => share(a.points) - share(b.points) || b.attempts - a.attempts).slice(0, count);
}

export interface PointsLost {
  itemId: string;
  type: ItemTypeId;
  position: number | undefined;
  lost: number;
  max: number;
}

/**
 * The questions that cost the most raw points, most first. Raw points favour long items
 * (a Read Aloud is worth a point per word), so the share lost is reported alongside.
 */
export function costliest(attempts: readonly ScoredAttempt[], count = 10): PointsLost[] {
  return attempts
    .filter(scored)
    .map((a) => ({ itemId: a.itemId, type: a.type, position: a.position, lost: a.max - a.score, max: a.max }))
    .filter((row) => row.lost > 0)
    .toSorted((a, b) => b.lost - a.lost || b.lost / b.max - a.lost / a.max)
    .slice(0, count);
}

export interface TypeBreakdown {
  type: ItemTypeId;
  questions: number;
  scored: number;
  points: Points;
}

/** Per item type in a mock: questions asked, how many have a score, points earned. */
export function breakdown(attempts: readonly ScoredAttempt[]): TypeBreakdown[] {
  const rows = new Map<ItemTypeId, TypeBreakdown>();
  for (const attempt of attempts) {
    const row = rows.get(attempt.type) ?? { type: attempt.type, questions: 0, scored: 0, points: { score: 0, max: 0 } };
    row.questions += 1;
    if (scored(attempt)) {
      row.scored += 1;
      row.points = add(row.points, attempt);
    }
    rows.set(attempt.type, row);
  }
  return [...rows.values()];
}

export type Offsets = Record<Skill, number>;
export const NO_OFFSET: Offsets = { listening: 0, reading: 0, writing: 0, speaking: 0 };

type ScaleConfig = Pick<AppConfig, 'scale' | 'skillPooling'>;

/** Skill estimates for a set of attempts, with the given calibration offsets (none by default). */
export function skillEstimates(attempts: readonly ScoredAttempt[], config: ScaleConfig, offsets: Offsets = NO_OFFSET): SkillEstimates {
  const results: ItemResult[] = attempts.filter(scored).map(({ type, score, max }) => ({ type, score, max }));
  return estimateSkills(results, { scale: config.scale, skillPooling: config.skillPooling, calibrationOffset: offsets });
}

export interface RunEstimate {
  runId: number;
  mockId: string;
  /** ISO timestamp the mock was finished. */
  at: string;
  /** Uncalibrated: calibration is worked out from these. */
  estimates: SkillEstimates;
}

/** One official result she entered: a Pearson Scored Practice Test or a real test. */
export interface OfficialScores {
  /** ISO date (yyyy-mm-dd) of the test. */
  date: string;
  scores: Record<Skill, number>;
}

export interface CalibrationPair {
  official: OfficialScores;
  run: RunEstimate;
  /** Official minus app estimate, per skill (null when the mock had no estimate for it). */
  differences: Record<Skill, number | null>;
}

/** A mock pairs with an official result when it was finished up to this many days before it. */
export const CALIBRATION_WINDOW_DAYS = 14;

/**
 * Per-skill calibration: pair each official result with the latest finished mock in the
 * CALIBRATION_WINDOW_DAYS before it (or on the same day), take official minus app
 * estimate, and average over the pairs. Always computed from uncalibrated estimates,
 * so turning calibration on cannot feed back into the offsets.
 */
export function calibration(officials: readonly OfficialScores[], runs: readonly RunEstimate[]): { offsets: Offsets; pairs: CalibrationPair[] } {
  const pairs: CalibrationPair[] = [];
  for (const official of officials) {
    const end = Date.parse(`${official.date}T23:59:59.999Z`);
    const start = end - (CALIBRATION_WINDOW_DAYS + 1) * 86_400_000;
    const run = runs
      .filter((r) => Date.parse(r.at) <= end && Date.parse(r.at) > start)
      .toSorted((a, b) => b.at.localeCompare(a.at))[0];
    if (!run) continue;
    const differences = Object.fromEntries(
      SKILLS.map((skill) => {
        const estimate = run.estimates[skill];
        return [skill, estimate ? official.scores[skill] - estimate.scaled : null];
      }),
    ) as Record<Skill, number | null>;
    pairs.push({ official, run, differences });
  }
  const offsets = Object.fromEntries(
    SKILLS.map((skill) => {
      const values = pairs.flatMap((pair) => (pair.differences[skill] === null ? [] : [pair.differences[skill]]));
      return [skill, values.length === 0 ? 0 : Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)];
    }),
  ) as Offsets;
  return { offsets, pairs };
}
