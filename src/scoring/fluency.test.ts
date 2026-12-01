import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import { carriedPronunciation, estimateFluency, estimatePronunciation, findPauses, type TimedWord } from './fluency.ts';

/** Words spoken back to back at an even pace (default 150 words per minute). */
function timed(text: string, secondsPerWord = 0.4, startAt = 0.5): TimedWord[] {
  return text.split(' ').map((word, i) => ({ text: ` ${word}`, start: startAt + i * secondsPerWord, end: startAt + (i + 1) * secondsPerWord }));
}
/** The same words with a silence after the word at `index`: later words move back by its length. */
function withPause(words: TimedWord[], index: number, seconds: number) {
  const startMs = words[index]!.end * 1000;
  const shifted = words.map((word, i) => (i > index ? { ...word, start: word.start + seconds, end: word.end + seconds } : word));
  return { words: shifted, pause: { startMs, endMs: startMs + seconds * 1000 } };
}
const sentence = 'the museum opens at nine on every weekday in summer';
const fluency = (words: TimedWord[], pauses: { startMs: number; endMs: number }[] = [], config = defaultConfig) => estimateFluency(words, pauses, config);

describe('pauses from loudness', () => {
  const frames = (levels: number[]) => levels.map((rms, i) => ({ ms: i * 100, rms }));

  it('finds silences of at least the minimum length between sounds', () => {
    const levels = [0, 0, 0.5, 0.5, 0, 0, 0, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0];
    expect(findPauses(frames(levels), 0.1, 500)).toEqual([{ startMs: 300, endMs: 900 }]);
  });

  it('ignores silence before the first sound and after the last, and a silent recording', () => {
    expect(findPauses(frames([0, 0, 0, 0, 0, 0, 0.5, 0.5, 0, 0, 0, 0, 0, 0]), 0.1, 500)).toEqual([]);
    expect(findPauses(frames([0, 0, 0, 0, 0, 0, 0, 0]), 0.1, 500)).toEqual([]);
  });

  it('uses the given threshold', () => {
    const levels = [0.5, 0.05, 0.05, 0.05, 0.05, 0.05, 0.5];
    expect(findPauses(frames(levels), 0.1, 500)).toHaveLength(1);
    expect(findPauses(frames(levels), 0.01, 500)).toHaveLength(0);
  });
});

describe('oral fluency estimate', () => {
  it('5 for no hesitations, repetitions or false starts at a normal pace', () => {
    expect(fluency(timed(sentence))).toMatchObject({ score: 5, max: 5, wordsPerMinute: 150, paceInBand: true });
  });

  it('4 for exactly one hesitation inside a phrase', () => {
    const { words, pause } = withPause(timed(sentence), 2, 0.8);
    const result = fluency(words, [pause]);
    expect(result).toMatchObject({ score: 4, wordsPerMinute: 150 });
    expect(result.hesitations).toHaveLength(1);
    expect(result.hesitations[0]?.afterWord).toBe('opens');
    expect(result.hesitations[0]?.seconds).toBeCloseTo(0.8);
  });

  it('does not count a pause at punctuation, before the first word or after the last', () => {
    const { words, pause: atFullStop } = withPause(timed('the museum opens at nine. it closes at five on every weekday'), 4, 0.8);
    const beforeSpeech = { startMs: 0, endMs: 0 };
    const afterSpeech = { startMs: words.at(-1)!.end * 1000, endMs: words.at(-1)!.end * 1000 };
    expect(fluency(words, [atFullStop, beforeSpeech, afterSpeech])).toMatchObject({ score: 5, hesitations: [] });
  });

  it('4 for one repeated word, and one filler also counts', () => {
    expect(fluency(timed('the museum museum opens at nine on every weekday in summer'))).toMatchObject({ score: 4, repetitions: ['museum'] });
    expect(fluency(timed('the museum um opens at nine on every weekday in summer'))).toMatchObject({ score: 4, fillers: ['um'] });
  });

  it('counts a restarted phrase or a cut-off word as a false start', () => {
    expect(fluency(timed('the museum the museum opens at nine on every weekday in summer'))).toMatchObject({ score: 4, falseStarts: ['the museum'], repetitions: [] });
    expect(fluency(timed('the museum opens at the museum opens at nine on every weekday'))).toMatchObject({ falseStarts: ['the museum opens at'] });
    expect(fluency(timed('the mus- museum opens at nine on every weekday in summer'))).toMatchObject({ score: 4, falseStarts: ['mus-'] });
  });

  it('drops a point for each further problem and bottoms out at 0', () => {
    const withPauses = (n: number, secondsPerWord = 0.4) => {
      let words = timed(sentence, secondsPerWord);
      const pauses = [];
      for (let i = 0; i < n; i++) {
        const next = withPause(words, i, 0.6);
        words = next.words;
        pauses.push(next.pause);
      }
      return fluency(words, pauses).score;
    };
    expect([2, 3, 4, 5, 6, 7, 9].map((n) => withPauses(n))).toEqual([3, 2, 2, 1, 1, 0, 0]);
    // A slow pace on top of many hesitations still cannot go below 0.
    expect(withPauses(8, 0.6)).toBe(0);
  });

  it('takes one point off for a pace outside the target band, which is a setting', () => {
    const slow = timed(sentence, 0.6);
    expect(fluency(slow)).toMatchObject({ score: 4, wordsPerMinute: 100, paceInBand: false });
    expect(fluency(timed(sentence, 0.3))).toMatchObject({ score: 4, wordsPerMinute: 200 });
    const relaxed = { fluency: { ...defaultConfig.fluency, wpmMin: 90 } };
    expect(estimateFluency(slow, [], relaxed)).toMatchObject({ score: 5, paceInBand: true });
  });

  it('0 for silence, and no pace for a single instant', () => {
    expect(fluency([])).toMatchObject({ score: 0, wordsPerMinute: 0 });
    expect(fluency([{ text: 'yes', start: 1, end: 1 }])).toMatchObject({ wordsPerMinute: 0, paceInBand: false });
    expect(fluency([{ text: ' ...', start: 1, end: 2 }, { text: ' yes', start: 2, end: 2.4 }]).repetitions).toEqual([]);
  });
});

describe('pronunciation estimate', () => {
  it('is the share of expected words recognised, on 0-5', () => {
    expect(estimatePronunciation(10, 10)).toEqual({ score: 5, max: 5, share: 1 });
    expect(estimatePronunciation(9, 10).score).toBe(5);
    expect(estimatePronunciation(8, 10).score).toBe(4);
    expect(estimatePronunciation(5, 10).score).toBe(3);
    expect(estimatePronunciation(0, 10).score).toBe(0);
  });

  it('handles no expected words and never exceeds 5', () => {
    expect(estimatePronunciation(0, 0)).toMatchObject({ score: 0, share: 0 });
    expect(estimatePronunciation(12, 10).score).toBe(5);
  });
});

describe('pronunciation carried to the open speaking tasks', () => {
  const sample = (day: number, score: number) => ({ at: `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`, score });

  it('is null with no Read Aloud or Repeat Sentence history', () => {
    expect(carriedPronunciation([], 10)).toBeNull();
  });

  it('averages the newest attempts in the window, by date rather than list order, rounded to a whole point', () => {
    const history = [sample(1, 0), sample(5, 4), sample(3, 5), sample(4, 4), sample(2, 0)];
    expect(carriedPronunciation(history, 3)).toEqual({ score: 4, max: 5, mean: 13 / 3, samples: 3 });
  });

  it('uses every attempt when there are fewer than the window, and rounds half up', () => {
    expect(carriedPronunciation([sample(1, 3), sample(2, 4)], 10)).toEqual({ score: 4, max: 5, mean: 3.5, samples: 2 });
  });

  it('treats a window below one as one', () => {
    expect(carriedPronunciation([sample(1, 2), sample(2, 5)], 0)).toMatchObject({ score: 5, samples: 1 });
  });
});
