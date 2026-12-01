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
  const lower = spellingKey(word);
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

// ---------- spelling variants ----------

/** Whole-word AU/GB -> US pairs that no ending rule covers. */
const VARIANT_WORDS: Record<string, string> = {
  programme: 'program', programmes: 'programs', grey: 'gray', ageing: 'aging', judgement: 'judgment',
  enrolment: 'enrollment', enrolments: 'enrollments', fulfil: 'fulfill', fulfilment: 'fulfillment',
  sceptic: 'skeptic', sceptics: 'skeptics', sceptical: 'skeptical', scepticism: 'skepticism',
  practise: 'practice', practised: 'practiced', practising: 'practicing', tyre: 'tire', tyres: 'tires',
  cheque: 'check', cheques: 'checks', aluminium: 'aluminum', mould: 'mold', plough: 'plow', storey: 'story',
  storeys: 'stories', draught: 'draft', jewellery: 'jewelry', manoeuvre: 'maneuver', pyjamas: 'pajamas',
};

/** Ending rules, each applied to words of at least `minLength` letters. */
const VARIANT_RULES: readonly [RegExp, string, number][] = [
  [/yse(s|d)?$/, 'yze$1', 5], // analyse, paralysed
  [/(?<=\w{3})is(e|es|ed|ing|ation|ations|er|ers)$/, 'iz$1', 6], // organise, realisation
  [/(?<=[^aeiou])our(s|ed|ing|ite|ites|able|ful|hood|hoods|ly)?$/, 'or$1', 6], // colour, favourite, neighbourhood
  [/(?<=[^aeiou])re(s)?$/, 'er$1', 5], // centre, theatres
  [/(?<=[^aeiou])red$/, 'ered', 6], // centred
  [/(el|al)l(ed|ing|er|ers|or|ors)$/, '$1$2', 7], // travelled, modelling, counsellor
  [/ogue(s)?$/, 'og$1', 6], // catalogue, dialogues
  [/ence(s)?$/, 'ense$1', 6], // defence, licence
  [/ae(?=\w)/, 'e', 6], // paediatric, archaeology
  [/oe(?=\w)/, 'e', 6], // oestrogen, manoeuvre
];

/**
 * One key for every AU/GB/US spelling of a word ("colour" and "color" both give
 * "color"). Applied to both sides of a comparison, so a rule that over-reaches on a
 * word only ever merges it with a non-word, never changes which real words match.
 */
export function spellingKey(word: string): string {
  const lower = word.toLowerCase();
  const listed = VARIANT_WORDS[lower];
  if (listed) return listed;
  let key = lower;
  for (const [pattern, replacement, minLength] of VARIANT_RULES) {
    if (key.length >= minLength) key = key.replace(pattern, replacement);
  }
  return key;
}
