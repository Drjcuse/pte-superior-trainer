import { tokens, type TokenOptions } from './tokens.ts';

export interface Score {
  score: number;
  max: number;
}

/**
 * Multiple Choice Multiple Answers and Highlight Incorrect Words:
 * +1 per correct selection, -1 per wrong selection, never below 0.
 */
export function scorePlusMinus<T>(selected: readonly T[], correct: readonly T[]): Score & { right: number; wrong: number } {
  const key = new Set(correct);
  const chosen = new Set(selected);
  let right = 0;
  let wrong = 0;
  for (const choice of chosen) {
    if (key.has(choice)) right += 1;
    else wrong += 1;
  }
  return { score: Math.max(0, right - wrong), max: key.size, right, wrong };
}

/** Single-answer items: 1 for the correct choice, otherwise 0. */
export function scoreSingle<T>(selected: T | null, correct: T): Score {
  return { score: selected === correct ? 1 : 0, max: 1 };
}

/**
 * Re-order Paragraphs: 1 point for each pair that sits together, in order, in both
 * the response and the correct sequence. Maximum n - 1.
 */
export function scoreAdjacentPairs<T>(response: readonly T[], correctOrder: readonly T[]): Score {
  const follows = new Map<T, T>();
  correctOrder.forEach((item, i) => {
    const next = correctOrder[i + 1];
    if (next !== undefined) follows.set(item, next);
  });
  let score = 0;
  response.forEach((item, i) => {
    if (i + 1 < response.length && follows.get(item) === response[i + 1]) score += 1;
  });
  return { score, max: Math.max(0, correctOrder.length - 1) };
}

/** Exact comparison, used where the response is picked from given words. */
export const EXACT: TokenOptions = { caseSensitive: true, punctuationSensitive: true };

/**
 * Fill in the Blanks (all three kinds): 1 per blank whose response matches the answer.
 * Typed blanks pass the configured case and punctuation options; picked words use EXACT.
 */
export function scoreBlanks(
  responses: readonly (string | null)[],
  answers: readonly string[],
  options: TokenOptions,
): Score & { correct: boolean[] } {
  const normalise = (value: string) => tokens(value, options).join(' ');
  const correct = answers.map((answer, i) => {
    const response = responses[i];
    return typeof response === 'string' && normalise(response) !== '' && normalise(response) === normalise(answer);
  });
  return { score: correct.filter(Boolean).length, max: answers.length, correct };
}

/**
 * Write from Dictation: 1 per correctly spelled word of the sentence.
 * Order-insensitive (default): each sentence word is credited once if it was typed anywhere.
 * Order-sensitive: only words typed in the original order count (longest common subsequence).
 */
export function scoreDictation(
  typed: string,
  sentence: string,
  options: TokenOptions & { orderSensitive: boolean },
): Score & { missed: string[] } {
  const reference = tokens(sentence, options);
  const response = tokens(typed, options);
  const credited = options.orderSensitive ? inSequence(reference, response) : anywhere(reference, response);
  return {
    score: credited.filter(Boolean).length,
    max: reference.length,
    missed: reference.filter((_, i) => !credited[i]),
  };
}

function anywhere(reference: string[], response: string[]): boolean[] {
  const available = new Map<string, number>();
  for (const word of response) available.set(word, (available.get(word) ?? 0) + 1);
  return reference.map((word) => {
    const left = available.get(word) ?? 0;
    if (left === 0) return false;
    available.set(word, left - 1);
    return true;
  });
}

/** Marks the reference words that belong to a longest common subsequence with the response. */
function inSequence(reference: string[], response: string[]): boolean[] {
  const rows = reference.length;
  const cols = response.length;
  const length = Array.from({ length: rows + 1 }, () => Array.from({ length: cols + 1 }, () => 0));
  const at = (i: number, j: number) => length[i]![j]!;
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      length[i]![j] = reference[i] === response[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const credited = Array.from({ length: rows }, () => false);
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (reference[i] === response[j]) {
      credited[i] = true;
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  return credited;
}

/**
 * Answer Short Question: 1 if the spoken answer contains an accepted answer as a
 * whole word or phrase, otherwise 0.
 */
export function scoreShortAnswer(transcript: string, acceptedAnswers: readonly string[]): Score {
  const loose = { caseSensitive: false, punctuationSensitive: false };
  const spoken = ` ${tokens(transcript, loose).join(' ')} `;
  const hit = acceptedAnswers.some((answer) => {
    const wanted = tokens(answer, loose).join(' ');
    return wanted !== '' && spoken.includes(` ${wanted} `);
  });
  return { score: hit ? 1 : 0, max: 1 };
}
