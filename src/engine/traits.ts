import type { Attempt } from '../storage/db.ts';
import type { Outcome } from './score.ts';

/** The per-trait scores of an outcome, keyed by trait. */
export function traitScores(outcome: Outcome): NonNullable<Attempt['traits']> {
  return Object.fromEntries(outcome.lines.flatMap((line) => (line.trait ? [[line.trait, { score: line.score, max: line.max }]] : [])));
}
