import { words } from '../lib/text.ts';

export interface TokenOptions {
  caseSensitive: boolean;
  punctuationSensitive: boolean;
}

/** Comparison used for speech transcripts: case and punctuation never matter. */
export const LOOSE: TokenOptions = { caseSensitive: false, punctuationSensitive: false };

const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** Splits text into comparable words. Tokens that are only punctuation are dropped. */
export function tokens(text: string, options: TokenOptions): string[] {
  return words(text)
    .map((word) => {
      const stripped = options.punctuationSensitive ? word : word.replace(EDGE_PUNCTUATION, '');
      return options.caseSensitive ? stripped : stripped.toLowerCase();
    })
    .filter(Boolean);
}

const SENTENCE_END = /[.!?]+["')\]]*(?=\s|$)/g;

/** Sentences, split at full stops, question marks and exclamation marks. */
export function sentences(text: string): string[] {
  return text
    .replace(SENTENCE_END, (end) => `${end}\u0000`)
    .split('\u0000')
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/** A light stem so that plurals and common verb endings match their base word. */
export function stem(word: string): string {
  const lower = word.toLowerCase();
  for (const ending of ['ing', 'ed', 'es', 's']) {
    if (lower.length - ending.length >= 3 && lower.endsWith(ending)) return lower.slice(0, -ending.length);
  }
  return lower;
}

export function stems(text: string): string[] {
  return tokens(text, LOOSE).map(stem);
}

const STOPWORDS = new Set(
  `a an the and or but so if of in on at to for from by with as is are was were be been being am
   it its this that these those there here i you he she we they me him her us them my your his our their
   do does did have has had will would can could may might shall should must not no yes
   very more most much many some any all each also just than then too about into over such
   what which who whom whose when where why how one two first second`.split(/\s+/),
);

/** Stems of the words that carry meaning (stopwords and one-letter tokens removed). */
export function contentStems(text: string): string[] {
  return tokens(text, LOOSE)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
    .map(stem);
}
