import { contentStems, sentences, tokens, LOOSE } from '../scoring/tokens.ts';
import { spokenText } from './markup.ts';
import type { ContentItem } from './schemas.ts';

/**
 * Near-duplicate check for the content bank. Two items are too close when:
 *
 *  1. Similar: the Jaccard similarity of their content-word sets (lower-cased, stopwords
 *     removed, lightly stemmed) is above `maxJaccard` (default 0.6). Any two items, any types.
 *  2. Shared passage: they contain the same sentence (normalised, at least
 *     `minSharedSentenceWords` words long), so one item's text was lifted into another.
 *     Two essay prompts are exempt: they legitimately share the standard task instruction
 *     ("Discuss both views and give your own opinion.").
 *  3. Contained: the smaller item's content words (at least `minContainedWords` of them)
 *     nearly all appear in the larger one (share above `maxContainment`), e.g. a dictation
 *     sentence lifted from a reading passage with one word changed.
 */
export interface DuplicateRules {
  maxJaccard: number;
  minSharedSentenceWords: number;
  maxContainment: number;
  minContainedWords: number;
}

export const DUPLICATE_RULES: DuplicateRules = {
  maxJaccard: 0.6,
  minSharedSentenceWords: 6,
  maxContainment: 0.9,
  minContainedWords: 5,
};

/** The text that makes an item what it is: what is read, heard or answered. */
export function primaryText(item: ContentItem): string {
  switch (item.type) {
    case 'read-aloud':
      return item.text;
    case 'fib-dropdown':
    case 'fib-drag-drop':
      return spokenText(item.text);
    case 'summarize-written-text':
    case 'mc-multiple-reading':
    case 'mc-single-reading':
      return item.passage;
    case 'write-essay':
      return item.prompt;
    case 'reorder-paragraphs':
      return item.paragraphs.join(' ');
    case 'describe-image':
      return item.modelAnswer;
    case 'summarize-group-discussion':
      return item.audio.turns.map((turn) => turn.text).join(' ');
    default:
      return spokenText(item.audio.text);
  }
}

export interface DuplicatePair {
  a: string;
  b: string;
  reason: string;
}

interface Prepared {
  id: string;
  essay: boolean;
  stems: Set<string>;
  sentences: Set<string>;
}

function prepare(item: ContentItem, rules: DuplicateRules): Prepared {
  const text = primaryText(item);
  const long = sentences(text)
    .map((s) => tokens(s, LOOSE).join(' '))
    .filter((s) => s.split(' ').length >= rules.minSharedSentenceWords);
  return { id: item.id, essay: item.type === 'write-essay', stems: new Set(contentStems(text)), sentences: new Set(long) };
}

function intersection(a: Set<string>, b: Set<string>): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let n = 0;
  for (const value of small) if (large.has(value)) n += 1;
  return n;
}

/** Every pair of items that is too close under the rules, with the reason. */
export function findDuplicates(items: readonly ContentItem[], rules: DuplicateRules = DUPLICATE_RULES): DuplicatePair[] {
  const prepared = items.map((item) => prepare(item, rules));
  const pairs: DuplicatePair[] = [];
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const a = prepared[i]!;
      const b = prepared[j]!;
      const shared = a.essay && b.essay ? undefined : [...a.sentences].find((s) => b.sentences.has(s));
      if (shared) {
        pairs.push({ a: a.id, b: b.id, reason: `share the sentence "${shared}"` });
        continue;
      }
      const common = intersection(a.stems, b.stems);
      const union = a.stems.size + b.stems.size - common;
      const jaccard = union === 0 ? 1 : common / union;
      if (jaccard > rules.maxJaccard) {
        pairs.push({ a: a.id, b: b.id, reason: `${Math.round(jaccard * 100)}% of content words in common` });
        continue;
      }
      const smaller = Math.min(a.stems.size, b.stems.size);
      if (smaller >= rules.minContainedWords && common / smaller > rules.maxContainment) {
        pairs.push({ a: a.id, b: b.id, reason: `${Math.round((100 * common) / smaller)}% of the shorter one's content words appear in the other` });
      }
    }
  }
  return pairs;
}
