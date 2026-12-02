import { LOOSE, tokens } from './tokens.ts';

/**
 * Spoken-form normalisation for comparing a transcript with the text that was read
 * or repeated. The recogniser writes "15th", "2" and "5%" where the passage says
 * "fifteenth", "two" and "five per cent", and may split or join hyphenated words
 * ("long term" for "long-term"). Both sides go through the same steps, so either
 * spelling compares equal.
 */

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: [number, string][] = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

const NUMBER_WORDS = new Set([...ONES, ...TENS.filter(Boolean), 'hundred', ...SCALES.map(([, name]) => name)]);

function underThousand(n: number): string[] {
  const words: string[] = [];
  if (n >= 100) words.push(ONES[Math.floor(n / 100)]!, 'hundred');
  const rest = n % 100;
  if (rest >= 20) words.push(TENS[Math.floor(rest / 10)]!, ...(rest % 10 ? [ONES[rest % 10]!] : []));
  else if (rest > 0 || words.length === 0) words.push(ONES[rest]!);
  return words;
}

/** A whole number in words ("and" left out: it is dropped on both sides anyway). */
export function cardinal(n: number): string[] {
  const words: string[] = [];
  let rest = n;
  for (const [size, name] of SCALES) {
    if (rest >= size) {
      words.push(...underThousand(Math.floor(rest / size)), name);
      rest %= size;
    }
  }
  return rest > 0 || words.length === 0 ? [...words, ...underThousand(rest)] : words;
}

/** Four digits without a comma, 1100–2099, are read as a year: "nineteen ninety", "two thousand and five". */
function year(n: number): string[] {
  if (n >= 2000 && n < 2010) return cardinal(n);
  const [high, low] = [Math.floor(n / 100), n % 100];
  return [...cardinal(high), ...(low === 0 ? ['hundred'] : low < 10 ? ['oh', ONES[low]!] : cardinal(low))];
}

function ordinal(words: string[]): string[] {
  const last = words.at(-1)!;
  const head = words.slice(0, -1);
  return [...head, ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`)];
}

/** Words for one numeric token, or undefined when it isn't one. */
export function numberWords(token: string): string[] | undefined {
  const ord = /^(\d+)(st|nd|rd|th)$/.exec(token);
  if (ord) return ordinal(cardinal(Number(ord[1])));
  if (/^\d{4}$/.test(token) && Number(token) >= 1100 && Number(token) < 2100) return year(Number(token));
  const num = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(token);
  if (!num) return undefined;
  const whole = cardinal(Number(num[1]!.replaceAll(',', '')));
  return num[2] ? [...whole, 'point', ...[...num[2]].map((d) => ONES[Number(d)]!)] : whole;
}

/** Transcript or reference text as comparable spoken words. */
export function spokenWords(text: string): string[] {
  const expanded = tokens(text.replace(/(\d)\s?%/g, '$1 per cent'), LOOSE).flatMap((token) =>
    token
      .split(/[-‐‑–]+/)
      .filter(Boolean)
      .flatMap((piece) => numberWords(piece) ?? (piece === 'percent' ? ['per', 'cent'] : [piece])),
  );
  // "one hundred and twenty" and "one hundred twenty" compare equal.
  return expanded.filter(
    (word, i) => !(word === 'and' && NUMBER_WORDS.has(expanded[i - 1] ?? '') && NUMBER_WORDS.has(expanded[i + 1] ?? '')),
  );
}
