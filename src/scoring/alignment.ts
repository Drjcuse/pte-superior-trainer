import type { AppConfig } from '../config.ts';
import { spokenWords } from './spoken-form.ts';
import { LOOSE, spellingKey, tokens } from './tokens.ts';

export type AlignmentOp =
  | { kind: 'match' | 'replace'; reference: string; spoken: string }
  | { kind: 'omit'; reference: string }
  | { kind: 'insert'; spoken: string };

// One edit costs EDIT. Among alignments with the same number of edits, the extra 1 on
// replacements and omissions picks the one that keeps the most reference words matched.
const EDIT = 10_000;
const INSERT = EDIT;
const REPLACE = EDIT + 1;
const OMIT = EDIT + 1;

/**
 * Word-level Levenshtein alignment of a transcript against the reference text. Spelling
 * variants count as the same word: the recogniser writes "color" for a passage's "colour".
 */
export function alignWords(reference: readonly string[], spoken: readonly string[]): AlignmentOp[] {
  const referenceKeys = reference.map(spellingKey);
  const spokenKeys = spoken.map(spellingKey);
  const same = (i: number, j: number) => referenceKeys[i] === spokenKeys[j];
  const rows = reference.length;
  const cols = spoken.length;
  // cost[i][j] = cost of turning reference[i..] into spoken[j..]
  const cost = Array.from({ length: rows + 1 }, (_row, i) =>
    Array.from({ length: cols + 1 }, (_col, j) => (i === rows ? (cols - j) * INSERT : j === cols ? (rows - i) * OMIT : 0)),
  );
  const at = (i: number, j: number) => cost[i]![j]!;
  const pair = (i: number, j: number) => at(i + 1, j + 1) + (same(i, j) ? 0 : REPLACE);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      cost[i]![j] = Math.min(pair(i, j), at(i + 1, j) + OMIT, at(i, j + 1) + INSERT);
    }
  }
  const ops: AlignmentOp[] = [];
  let i = 0;
  let j = 0;
  while (i < rows || j < cols) {
    const ref = reference[i];
    const word = spoken[j];
    if (ref !== undefined && word !== undefined && at(i, j) === pair(i, j)) {
      ops.push({ kind: same(i, j) ? 'match' : 'replace', reference: ref, spoken: word });
      i += 1;
      j += 1;
    } else if (ref !== undefined && at(i, j) === at(i + 1, j) + OMIT) {
      ops.push({ kind: 'omit', reference: ref });
      i += 1;
    } else {
      ops.push({ kind: 'insert', spoken: word! });
      j += 1;
    }
  }
  return ops;
}

export interface SpokenContent {
  score: number;
  max: number;
  ops: AlignmentOp[];
  /** Reference words said correctly, in sequence. */
  matched: number;
  /** Replaced + omitted + inserted words. */
  errors: number;
}

/**
 * Both sides are compared in spoken form, so "15th" matches "fifteenth" and "long term"
 * matches "long-term". `words` is the reference's own word count, as written.
 */
function align(referenceText: string, transcript: string) {
  const reference = spokenWords(referenceText);
  const ops = alignWords(reference, spokenWords(transcript));
  const matched = ops.filter((op) => op.kind === 'match').length;
  return { reference, words: tokens(referenceText, LOOSE).length, ops, matched, errors: ops.length - matched };
}

/**
 * Read Aloud Content: each replaced, omitted or inserted word is one error,
 * taken off the configured maximum.
 */
export function scoreReadAloudContent(
  passage: string,
  transcript: string,
  config: Pick<AppConfig, 'readAloudContentMax'>,
): SpokenContent {
  const { words, ops, matched, errors } = align(passage, transcript);
  const max = config.readAloudContentMax.kind === 'fixed' ? config.readAloudContentMax.max : words;
  // Saying nothing from the passage is Content 0 whatever the maximum.
  const score = matched === 0 ? 0 : Math.max(0, max - errors);
  return { score, max, ops, matched, errors };
}

/**
 * Repeat Sentence Content: 3 = every word in sequence, 2 = at least half,
 * 1 = under half, 0 = almost nothing (configurable share). Extra words and
 * hesitations do not count against Content.
 */
export function scoreRepeatSentenceContent(
  sentence: string,
  transcript: string,
  config: Pick<AppConfig, 'repeatSentenceZeroBelowShare'>,
): SpokenContent & { share: number } {
  const { reference, ops, matched, errors } = align(sentence, transcript);
  const share = reference.length === 0 ? 0 : matched / reference.length;
  let score: number;
  if (matched === 0 || share < config.repeatSentenceZeroBelowShare) score = 0;
  else if (share === 1) score = 3;
  else if (share >= 0.5) score = 2;
  else score = 1;
  return { score, max: 3, ops, matched, errors, share };
}
