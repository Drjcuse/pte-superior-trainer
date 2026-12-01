import type { AppConfig } from '../config.ts';
import { countWords } from '../lib/text.ts';
import { itemSpec } from '../spec/index.ts';
import type { ItemTypeId, TraitId } from '../spec/schema.ts';
import { coversPoint, type ContentPoint } from './coverage.ts';
import type { Score } from './objective.ts';
import { contentStems, LOOSE, sentences, tokens } from './tokens.ts';

export type WritingItemType = 'summarize-written-text' | 'write-essay' | 'summarize-spoken-text';

export type FormFailure =
  | 'word-count'
  | 'not-one-sentence'
  | 'all-caps'
  | 'no-punctuation'
  | 'bullets'
  | 'very-short-sentences';

const BULLET_LINE = /^\s*(?:[-*•–]|\d+[.)])\s+/;

function isAllCaps(text: string): boolean {
  return /\p{L}/u.test(text) && text === text.toUpperCase();
}

function isMostlyBullets(text: string): boolean {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  return lines.filter((line) => BULLET_LINE.test(line)).length > lines.length / 2;
}

function medianSentenceWords(text: string): number {
  const lengths = sentences(text)
    .map(countWords)
    .toSorted((a, b) => a - b);
  return lengths[Math.floor(lengths.length / 2)] ?? 0;
}

/**
 * Form, exactly as the spec's form rule states it: the word-count band gives the
 * score, and any zero trigger (wrong length, not one sentence, all capitals,
 * no punctuation, bullets, very short sentences) makes it 0.
 */
export function scoreForm(
  type: WritingItemType,
  text: string,
  config: Pick<AppConfig, 'heuristics'>,
): Score & { wordCount: number; failures: FormFailure[] } {
  const { form, traits } = itemSpec(type).scoring;
  const max = traits.find((trait) => trait.id === 'form')?.max;
  if (!form || !max) throw new Error(`Item type "${type}" has no form rule`);

  const wordCount = countWords(text);
  const band = form.bands.find((b) => wordCount >= b.minWords && wordCount <= b.maxWords);
  const failures: FormFailure[] = [];
  if (!band) failures.push('word-count');
  if (form.singleSentence && sentences(text).length !== 1) failures.push('not-one-sentence');
  const bullets: FormFailure[] = isMostlyBullets(text) ? ['bullets'] : [];
  const veryShort: FormFailure[] =
    medianSentenceWords(text) < config.heuristics.veryShortSentenceWords ? ['very-short-sentences'] : [];
  const triggered: Record<(typeof form.zeroIf)[number], FormFailure[]> = {
    'all-caps': isAllCaps(text) ? ['all-caps'] : [],
    'no-punctuation': /[.,;:!?]/.test(text) ? [] : ['no-punctuation'],
    bullets,
    'bullets-or-very-short-sentences': [...bullets, ...veryShort],
  };
  failures.push(...form.zeroIf.flatMap((trigger) => triggered[trigger]));
  return { score: band && failures.length === 0 ? band.score : 0, max, wordCount, failures };
}

// ---------- spelling ----------

const WORD = /(?<![\p{L}\p{N}])\p{L}[\p{L}'’-]*/gu;

/**
 * Distinct misspelled words. A capitalised word the dictionary does not know is
 * accepted only when it appears, spelled the same way, in the item's own material
 * (prompt, passage or transcript): that is a name the writer copied correctly.
 */
export function findSpellingErrors(
  text: string,
  isKnownWord: (word: string) => boolean,
  itemMaterial: readonly string[] = [],
): string[] {
  const clean = (raw: string) => raw.replace(/’/g, "'").replace(/'s$|[-']+$/, '');
  const known = (word: string) => isKnownWord(word) || isKnownWord(word.toLowerCase());
  const namesInItem = new Set(itemMaterial.flatMap((source) => (source.match(WORD) ?? []).map(clean)));
  const errors = new Set<string>();
  for (const raw of text.match(WORD) ?? []) {
    const word = clean(raw);
    const copiedName = /^\p{Lu}/u.test(word) && namesInItem.has(word);
    if (word.length < 2 || known(word) || word.split('-').every((part) => part !== '' && known(part)) || copiedName) continue;
    errors.add(word.toLowerCase());
  }
  return [...errors];
}

/** Spelling trait: 2 = no errors, 1 = one error, 0 = more than one. */
export function scoreSpelling(errorCount: number): Score {
  return { score: Math.max(0, 2 - errorCount), max: 2 };
}

// ---------- item totals ----------

export interface ItemTotal extends Score {
  /** The gate trait that scored 0 and so zeroed the item, if any. */
  zeroedBy: TraitId | null;
  /** The traits this item type is scored on, in spec order. */
  traitIds: TraitId[];
}

/**
 * Adds up an item's trait scores. If a gate trait (Content, and Form on writing
 * items) is 0, the whole item scores 0.
 */
export function totalTraits(
  type: ItemTypeId,
  traits: Partial<Record<TraitId, Score>>,
  /** Traits that cannot be estimated for this response; they are left out of score and maximum. */
  unavailable: readonly TraitId[] = [],
): ItemTotal {
  const { scoring } = itemSpec(type);
  let score = 0;
  let max = 0;
  for (const trait of scoring.traits) {
    if (unavailable.includes(trait.id)) continue;
    const given = traits[trait.id];
    if (!given) throw new Error(`Missing "${trait.id}" score for ${type}`);
    score += given.score;
    max += given.max;
  }
  const zeroedBy = (scoring.gateTraits ?? []).find((gate) => traits[gate]?.score === 0) ?? null;
  const traitIds = scoring.traits.map((trait) => trait.id).filter((id) => !unavailable.includes(id));
  return { score: zeroedBy ? 0 : score, max, zeroedBy, traitIds };
}

// ---------- heuristic estimates (not Pearson's scoring) ----------

type HeuristicConfig = Pick<AppConfig, 'heuristics'>;

/** Scores by the highest threshold reached: steps are [minimum value, score] pairs. */
function step(value: number, steps: readonly (readonly [number, number])[]): number {
  return steps.find(([minimum]) => value >= minimum)?.[1] ?? 0;
}

/** Estimate: Content as the share of expected points the response covers. */
export function estimateContent(
  response: string,
  points: readonly ContentPoint[],
  max: number,
  config: HeuristicConfig,
): Score & { covered: boolean[] } {
  const covered = points.map((point) => coversPoint(response, point, config));
  const share = points.length === 0 ? 0 : covered.filter(Boolean).length / points.length;
  return { score: Math.round(max * share), max, covered };
}

export type GrammarIssue =
  | 'sentence-without-capital'
  | 'missing-end-punctuation'
  | 'repeated-word'
  | 'lowercase-i'
  | 'space-before-punctuation'
  | 'a-before-vowel';

/** Estimate: surface checks only. 2 = no issues, 1 = one or two, 0 = more. */
export function estimateGrammar(text: string): Score & { issues: GrammarIssue[] } {
  const issues: GrammarIssue[] = [];
  const all = sentences(text);
  for (const sentence of all) {
    if (/^["'(]*\p{Ll}/u.test(sentence)) issues.push('sentence-without-capital');
  }
  if (all.length > 0 && !/[.!?]["')\]]*$/.test(text.trim())) issues.push('missing-end-punctuation');
  for (const _ of text.matchAll(/\b(\p{L}+)\s+\1\b/giu)) issues.push('repeated-word');
  for (const _ of text.matchAll(/(?<![\p{L}'’])i(?![\p{L}])/gu)) issues.push('lowercase-i');
  for (const _ of text.matchAll(/\s[,.;:!?]/g)) issues.push('space-before-punctuation');
  for (const _ of text.matchAll(/\ba\s+[aei]\p{L}/giu)) issues.push('a-before-vowel');
  return { score: step(-issues.length, [[0, 2], [-2, 1]]), max: 2, issues };
}

/** Estimate: lexical range from word variety and the share of longer words. */
export function estimateVocabulary(text: string): Score & { variety: number; longWordShare: number } {
  const all = contentStems(text);
  const variety = all.length === 0 ? 0 : new Set(all).size / all.length;
  const longWordShare = all.length === 0 ? 0 : all.filter((word) => word.length >= 7).length / all.length;
  const score = step(variety, [[0.6, 1]]) + step(longWordShare, [[0.2, 1]]);
  return { score, max: 2, variety, longWordShare };
}

const CONNECTIVES = [
  'however', 'therefore', 'moreover', 'furthermore', 'consequently', 'nevertheless', 'although', 'whereas',
  'because', 'despite', 'for example', 'for instance', 'in contrast', 'as a result', 'in addition',
  'on the other hand', 'while', 'since', 'unless', 'thus', 'hence', 'firstly', 'secondly', 'finally',
];
const CONCLUSION_MARKERS = ['in conclusion', 'to conclude', 'in summary', 'to sum up', 'overall', 'on balance'];
const SUBORDINATORS = ['although', 'because', 'which', 'whereas', 'while', 'unless', 'since', 'if', 'that', 'who', 'when', 'whether'];

function phrasesIn(text: string, phrases: readonly string[]): string[] {
  const spoken = ` ${tokens(text, LOOSE).join(' ')} `;
  return phrases.filter((phrase) => spoken.includes(` ${phrase} `));
}

function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n|\n/).filter((p) => p.trim() !== '');
}

export interface Checked extends Score {
  /** Points awarded per check, so feedback can show where marks were lost. */
  parts: Record<string, number>;
}

function sum(parts: Record<string, number>, max: number): Checked {
  return { score: Object.values(parts).reduce((a, b) => a + b, 0), max, parts };
}

/** Estimate: Development, Structure & Coherence from paragraphing and linking. */
export function estimateDevelopment(essay: string, prompt: string): Checked {
  const paras = paragraphs(essay);
  const promptWords = new Set(contentStems(prompt));
  const opening = contentStems(paras[0] ?? '');
  return sum(
    {
      paragraphs: step(paras.length, [[4, 2], [3, 1]]),
      linking: step(phrasesIn(essay, CONNECTIVES).length, [[4, 2], [2, 1]]),
      conclusion: step(phrasesIn(paras.at(-1) ?? '', CONCLUSION_MARKERS).length, [[1, 1]]),
      addressesPrompt: opening.some((word) => promptWords.has(word)) ? 1 : 0,
    },
    6,
  );
}

/** Estimate: General Linguistic Range from sentence complexity and variety. */
export function estimateLinguisticRange(essay: string): Checked {
  const all = sentences(essay);
  const lengths = all.map(countWords);
  const mean = lengths.reduce((a, b) => a + b, 0) / Math.max(1, lengths.length);
  const spread = Math.sqrt(lengths.reduce((a, n) => a + (n - mean) ** 2, 0) / Math.max(1, lengths.length));
  const complexShare = all.filter((s) => phrasesIn(s, SUBORDINATORS).length > 0).length / Math.max(1, all.length);
  return sum(
    {
      complexSentences: step(complexShare, [[0.4, 2], [0.2, 1]]),
      sentenceVariety: step(spread, [[5, 2], [3, 1]]),
      wordRange: step(estimateVocabulary(essay).longWordShare, [[0.2, 2], [0.1, 1]]),
    },
    6,
  );
}
