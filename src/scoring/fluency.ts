import type { AppConfig } from '../config.ts';
import type { Score } from './objective.ts';
import { LOOSE, tokens } from './tokens.ts';

/**
 * Proxies for the two traits only Pearson's speech engine scores. Neither listens to
 * sounds: fluency counts pauses, repeats and restarts; pronunciation only asks whether
 * a speech recogniser could make out the expected words. Both are estimates.
 */

/** A word from the speech recogniser with its start and end time in seconds. */
export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface Pause {
  startMs: number;
  endMs: number;
}

export interface LoudnessFrame {
  /** Milliseconds since the recording started. */
  ms: number;
  rms: number;
}

/**
 * The silences inside a recording: runs of frames below the speech threshold that
 * last at least `minPauseMs`. Silence before the first sound and after the last is not a pause.
 */
export function findPauses(frames: readonly LoudnessFrame[], threshold: number, minPauseMs: number): Pause[] {
  const pauses: Pause[] = [];
  let lastLoudMs: number | null = null;
  for (const frame of frames) {
    if (frame.rms < threshold) continue;
    if (lastLoudMs !== null && frame.ms - lastLoudMs >= minPauseMs) pauses.push({ startMs: lastLoudMs, endMs: frame.ms });
    lastLoudMs = frame.ms;
  }
  return pauses;
}

// "mm" is left out on purpose: the recogniser also writes it for millimetres.
const FILLERS = new Set(['um', 'uh', 'er', 'erm', 'ah', 'hmm']);
const PHRASE_END = /[.,;:!?]["')\]]*$/;
/** Recogniser word times can lag the sound slightly. */
const TIMING_SLACK_MS = 150;

export interface Fluency extends Score {
  wordsPerMinute: number;
  paceInBand: boolean;
  /** Pauses inside a phrase, each with the word it followed. */
  hesitations: { afterWord: string; seconds: number }[];
  fillers: string[];
  /** Single words said twice in a row. */
  repetitions: string[];
  /** Phrases restarted, or words cut off. */
  falseStarts: string[];
}

/** 5 = no hesitation, repetition or false start; 4 = exactly one (the official descriptor). */
const SCORE_BY_DISFLUENCIES = [5, 4, 3, 2, 2, 1, 1];

/**
 * Oral Fluency estimate from the recogniser's words and the measured pauses
 * (which must lie between the first and last word). Pace outside the target band
 * costs one further point.
 */
export function estimateFluency(words: readonly TimedWord[], pauses: readonly Pause[], config: Pick<AppConfig, 'fluency'>): Fluency {
  const { wpmMin, wpmMax } = config.fluency;
  const first = words[0];
  const last = words.at(-1);
  if (!first || !last) {
    return { score: 0, max: 5, wordsPerMinute: 0, paceInBand: false, hesitations: [], fillers: [], repetitions: [], falseStarts: [] };
  }

  const hesitations = pauses.flatMap((pause) => {
    const before = words.findLast((word) => word.start * 1000 <= pause.startMs + TIMING_SLACK_MS);
    const midPhrase = before !== undefined && before !== last && !PHRASE_END.test(before.text.trim());
    return midPhrase ? [{ afterWord: before.text.trim(), seconds: (pause.endMs - pause.startMs) / 1000 }] : [];
  });

  const said = words.map((word) => ({ raw: word.text.trim(), token: tokens(word.text, LOOSE)[0] ?? '' })).filter((w) => w.token !== '');
  const fillers = said.filter((w) => FILLERS.has(w.token)).map((w) => w.token);
  const spoken = said.filter((w) => !FILLERS.has(w.token));
  const falseStarts = spoken.filter((w) => /[\p{L}](-|\.\.\.|…)$/u.test(w.raw)).map((w) => w.raw);
  const repetitions: string[] = [];
  const sequence = spoken.map((w) => w.token);
  const same = (i: number, n: number) => i + 2 * n <= sequence.length && sequence.slice(i, i + n).join(' ') === sequence.slice(i + n, i + 2 * n).join(' ');
  for (let i = 0; i < sequence.length; i++) {
    const restart = [5, 4, 3, 2].find((n) => same(i, n));
    if (restart) {
      falseStarts.push(sequence.slice(i, i + restart).join(' '));
      i += restart - 1;
    } else if (same(i, 1)) {
      repetitions.push(sequence[i]!);
    }
  }

  // Pace is measured over the time spent speaking: a pause already costs a point as a hesitation.
  const paused = pauses.reduce((total, pause) => total + (pause.endMs - pause.startMs) / 1000, 0);
  const minutes = (last.end - first.start - paused) / 60;
  const wordsPerMinute = minutes > 0 ? Math.round(said.length / minutes) : 0;
  const paceInBand = wordsPerMinute >= wpmMin && wordsPerMinute <= wpmMax;
  const disfluencies = hesitations.length + fillers.length + repetitions.length + falseStarts.length;
  const base = SCORE_BY_DISFLUENCIES[disfluencies] ?? 0;
  return {
    score: Math.max(0, base - (paceInBand ? 0 : 1)),
    max: 5,
    wordsPerMinute,
    paceInBand,
    hesitations,
    fillers,
    repetitions,
    falseStarts,
  };
}

/**
 * Pronunciation estimate, version 1: the share of the expected words the recogniser
 * made out, and nothing else. It cannot hear vowels, stress or accent, so it is the
 * weakest estimate in the app. Only possible when there is a text to compare against.
 */
export function estimatePronunciation(wordsRecognised: number, wordsExpected: number): Score & { share: number } {
  const share = wordsExpected > 0 ? Math.min(1, wordsRecognised / wordsExpected) : 0;
  return { score: Math.round(5 * share), max: 5, share };
}

/** One past Read Aloud or Repeat Sentence pronunciation estimate (0-5). */
export interface PronunciationSample {
  /** ISO timestamp of the attempt. */
  at: string;
  score: number;
}

export interface CarriedPronunciation extends Score {
  /** The unrounded mean of the samples used. */
  mean: number;
  /** How many attempts the mean is taken over. */
  samples: number;
}

/**
 * Pronunciation for the open speaking tasks (Describe Image, Re-tell Lecture, Summarize
 * Group Discussion, Respond to a Situation), which have no fixed text to measure it by:
 * the mean of the learner's newest `window` Read Aloud / Repeat Sentence estimates,
 * rounded to a whole point. Null when there is no history to carry.
 */
export function carriedPronunciation(history: readonly PronunciationSample[], window: number): CarriedPronunciation | null {
  const recent = history.toSorted((a, b) => b.at.localeCompare(a.at)).slice(0, Math.max(1, Math.floor(window)));
  if (recent.length === 0) return null;
  const mean = recent.reduce((total, sample) => total + sample.score, 0) / recent.length;
  return { score: Math.round(mean), max: 5, mean, samples: recent.length };
}
