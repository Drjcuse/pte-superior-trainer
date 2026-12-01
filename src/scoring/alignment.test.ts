import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import { alignWords, scoreReadAloudContent, scoreRepeatSentenceContent } from './alignment.ts';

const ten = 'the museum opens at nine on every weekday in summer';

describe('word alignment', () => {
  it('labels matches, replacements, omissions and insertions', () => {
    const ops = alignWords(['a', 'b', 'c', 'd'], ['a', 'x', 'd', 'e']);
    expect(ops.map((op) => op.kind)).toEqual(['match', 'replace', 'omit', 'match', 'insert']);
  });

  it('handles an empty transcript and an empty reference', () => {
    expect(alignWords(['a', 'b'], []).map((op) => op.kind)).toEqual(['omit', 'omit']);
    expect(alignWords([], ['a']).map((op) => op.kind)).toEqual(['insert']);
  });
});

describe('Read Aloud content', () => {
  const words = { readAloudContentMax: { kind: 'words-in-passage' } } as const;

  it('gives full marks for an exact reading, ignoring case and punctuation', () => {
    expect(scoreReadAloudContent('The museum opens at nine.', 'the museum opens at nine', words)).toMatchObject({
      score: 5,
      max: 5,
      errors: 0,
    });
  });

  it('counts each replaced, omitted or inserted word as one error', () => {
    const result = scoreReadAloudContent(ten, 'the museum closes at nine on every single weekday summer', words);
    expect(result).toMatchObject({ errors: 3, score: 7, max: 10, matched: 8 });
  });

  it('scores 0 when nothing from the passage is said', () => {
    expect(scoreReadAloudContent(ten, '', words).score).toBe(0);
    expect(scoreReadAloudContent(ten, 'completely unrelated speech', words).score).toBe(0);
  });

  it('does not go below 0 when there are more errors than points', () => {
    expect(scoreReadAloudContent('one two', 'one a b c d', words).score).toBe(0);
  });

  it('maximum: words in the passage by default, or a fixed maximum when configured', () => {
    const transcript = 'the museum opens at nine on every weekday summer';
    expect(scoreReadAloudContent(ten, transcript, defaultConfig)).toMatchObject({ score: 9, max: 10 });
    const fixed = { readAloudContentMax: { kind: 'fixed', max: 5 } } as const;
    expect(scoreReadAloudContent(ten, transcript, fixed)).toMatchObject({ score: 4, max: 5 });
  });
});

describe('Repeat Sentence content', () => {
  it('3 when every word is said in sequence', () => {
    expect(scoreRepeatSentenceContent(ten, ten, defaultConfig)).toMatchObject({ score: 3, max: 3, share: 1 });
  });

  it('3 despite a hesitation or an extra word, which Content ignores', () => {
    expect(scoreRepeatSentenceContent(ten, `um ${ten}`, defaultConfig).score).toBe(3);
  });

  it('2 with one omitted word of ten', () => {
    const result = scoreRepeatSentenceContent(ten, 'the museum opens at nine on every weekday summer', defaultConfig);
    expect(result).toMatchObject({ score: 2, share: 0.9 });
  });

  it('2 at exactly half, 1 below half', () => {
    expect(scoreRepeatSentenceContent(ten, 'the museum opens at nine', defaultConfig).score).toBe(2);
    expect(scoreRepeatSentenceContent(ten, 'the museum opens at', defaultConfig).score).toBe(1);
  });

  it('0 for silence or unrelated speech', () => {
    expect(scoreRepeatSentenceContent(ten, '', defaultConfig).score).toBe(0);
    expect(scoreRepeatSentenceContent(ten, 'something else entirely', defaultConfig).score).toBe(0);
    expect(scoreRepeatSentenceContent('', 'anything', defaultConfig)).toMatchObject({ score: 0, share: 0 });
  });

  it('"almost nothing" threshold: one word of ten scores 1 at the default 10% and 0 at 25%', () => {
    expect(defaultConfig.repeatSentenceZeroBelowShare).toBe(0.1);
    expect(scoreRepeatSentenceContent(ten, 'museum', defaultConfig).score).toBe(1);
    expect(scoreRepeatSentenceContent(ten, 'museum', { repeatSentenceZeroBelowShare: 0.25 }).score).toBe(0);
    expect(scoreRepeatSentenceContent(ten, 'the museum opens', { repeatSentenceZeroBelowShare: 0.25 }).score).toBe(1);
  });
});

describe('spelling variants in spoken content', () => {
  it('a Read Aloud passage in British spelling matches an American-spelled transcript', () => {
    const ops = alignWords(['the', 'colourful', 'centre', 'was', 'organised'], ['the', 'colorful', 'center', 'was', 'organized']);
    expect(ops.every((op) => op.kind === 'match')).toBe(true);
  });
});
