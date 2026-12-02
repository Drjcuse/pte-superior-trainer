import { gaps, segments, spokenText } from '../content/markup.ts';
import type { ContentItem } from '../content/schemas.ts';
import { alignWords, scoreBlanks, scoreDictation, tokens, type TokenOptions } from '../scoring/index.ts';

/**
 * The mistake notebook: every word she missed in Write from Dictation or a Listening
 * fill-in-the-blank, what she heard against what she typed, re-drilled on a Leitner
 * schedule (a word she gets right waits longer; a word she gets wrong comes back tomorrow).
 */

export type NotebookItemType = 'write-from-dictation' | 'fib-listening';

export interface NotebookEntry {
  /** `<item id>#<word index>` for dictation, `<item id>#gap<n>` for blanks. */
  key: string;
  itemId: string;
  type: NotebookItemType;
  /** The word in the recording. */
  heard: string;
  /** What she typed instead (null: nothing). */
  typed: string | null;
  /** The sentence it came from, with the word as "_____". */
  context: string;
  /** Leitner box 1–5; 6 means learned (no longer due). */
  box: number;
  /** ISO date (yyyy-mm-dd) it is next due. */
  due: string;
  /** ISO timestamp of the last mistake or review. */
  updatedAt: string;
  misses: number;
  reviews: number;
}

/** Days to wait after a right answer in each box. Box 6 = learned. */
export const BOX_DAYS = [1, 2, 4, 8, 16] as const;
export const LEARNED_BOX = BOX_DAYS.length + 1;

export interface Mistake {
  key: string;
  itemId: string;
  type: NotebookItemType;
  heard: string;
  typed: string | null;
  context: string;
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The sentence holding character `at` of `text`, with [start, end) replaced by a blank. */
function blankedSentence(text: string, start: number, end: number): string {
  const before = text.slice(0, start);
  const sentenceStart = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '));
  const after = text.slice(end);
  const stop = after.search(/[.?!](\s|$)/);
  const from = sentenceStart === -1 ? 0 : sentenceStart + 2;
  const to = stop === -1 ? text.length : end + stop + 1;
  return `${text.slice(from, start)}_____${text.slice(end, to)}`.trim();
}

/** The n-th whole word of `sentence` (counting as `tokens` does), blanked out. */
function blankWord(sentence: string, index: number): string {
  let seen = -1;
  return sentence.replace(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu, (word) => {
    seen += 1;
    return seen === index ? '_____' : word;
  });
}

type DictationItem = ContentItem<'write-from-dictation'>;
type ListeningBlanksItem = ContentItem<'fib-listening'>;

/** The words she missed in one answer, paired with what she typed instead. */
export function findMistakes(item: DictationItem | ListeningBlanksItem, response: string | readonly (string | null)[], options: TokenOptions & { orderSensitive: boolean }): Mistake[] {
  if (item.type === 'write-from-dictation') {
    const sentence = spokenText(item.audio.text);
    const typed = typeof response === 'string' ? response : '';
    const { missed } = scoreDictation(typed, sentence, options);
    if (missed.length === 0) return [];
    const reference = tokens(sentence, options);
    const ops = alignWords(reference, tokens(typed, options));
    // Walk the alignment, pairing each missed reference word with the word typed in its place.
    const left = new Map<string, number>();
    for (const word of missed) left.set(word, (left.get(word) ?? 0) + 1);
    const mistakes: Mistake[] = [];
    let index = -1;
    for (const op of ops) {
      if (op.kind === 'insert') continue;
      index += 1;
      if (op.kind === 'match') continue;
      const remaining = left.get(op.reference) ?? 0;
      if (remaining === 0) continue;
      left.set(op.reference, remaining - 1);
      mistakes.push({
        key: `${item.id}#${index}`,
        itemId: item.id,
        type: item.type,
        heard: op.reference,
        typed: op.kind === 'replace' ? op.spoken : null,
        context: blankWord(sentence, index),
      });
    }
    return mistakes;
  }

  const values = typeof response === 'string' ? [] : response;
  const answers = gaps(item.audio.text).map((gap) => gap.answer);
  const { correct } = scoreBlanks(values, answers, options);
  // The full text with every gap filled by its answer, so each mistake gets its own sentence.
  let text = '';
  const spans: [number, number][] = [];
  for (const segment of segments(item.audio.text)) {
    if (segment.kind === 'text') text += segment.text;
    else {
      spans.push([text.length, text.length + segment.gap.answer.length]);
      text += segment.gap.answer;
    }
  }
  return answers.flatMap((answer, i) => {
    if (correct[i]) return [];
    const typed = values[i]?.trim() || null;
    const [start, end] = spans[i]!;
    return [{ key: `${item.id}#gap${i}`, itemId: item.id, type: item.type, heard: answer, typed, context: blankedSentence(text, start, end) }];
  });
}

/**
 * Files new mistakes: a word not yet in the notebook starts in box 1, due today; a word
 * already there goes back to box 1, even if it had been learned.
 */
export function fileMistakes(existing: readonly (NotebookEntry | undefined)[], mistakes: readonly Mistake[], nowIso: string): NotebookEntry[] {
  const today = nowIso.slice(0, 10);
  return mistakes.map((mistake, i) => {
    const before = existing[i];
    return {
      ...mistake,
      box: 1,
      due: today,
      updatedAt: nowIso,
      misses: (before?.misses ?? 0) + 1,
      reviews: before?.reviews ?? 0,
    };
  });
}

/** One re-drill answer: right moves the word up a box (or to learned), wrong sends it to box 1 for tomorrow. */
export function review(entry: NotebookEntry, answer: string, nowIso: string, options: TokenOptions): { entry: NotebookEntry; correct: boolean } {
  const correct = scoreBlanks([answer], [entry.heard], options).correct[0]!;
  const today = nowIso.slice(0, 10);
  const box = correct ? Math.min(LEARNED_BOX, entry.box + 1) : 1;
  const wait = correct ? (BOX_DAYS[entry.box - 1] ?? 0) : 1;
  return {
    correct,
    entry: { ...entry, box, due: addDays(today, wait), updatedAt: nowIso, reviews: entry.reviews + 1, misses: entry.misses + (correct ? 0 : 1) },
  };
}

/** Words due for re-drill today, oldest due first, then lowest box. */
export function dueEntries(entries: readonly NotebookEntry[], nowIso: string): NotebookEntry[] {
  const today = nowIso.slice(0, 10);
  return entries
    .filter((entry) => entry.box < LEARNED_BOX && entry.due <= today)
    .toSorted((a, b) => a.due.localeCompare(b.due) || a.box - b.box || a.key.localeCompare(b.key));
}
