import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import {
  EXACT,
  scoreAdjacentPairs,
  scoreBlanks,
  scoreDictation,
  scorePlusMinus,
  scoreShortAnswer,
  scoreSingle,
} from './objective.ts';
import { contentStems, LOOSE, sentences, stem, tokens } from './tokens.ts';

describe('plus-minus items (Multiple Choice Multiple Answers, Highlight Incorrect Words)', () => {
  it('gives one point per correct selection', () => {
    expect(scorePlusMinus(['a', 'b'], ['a', 'b', 'c'])).toMatchObject({ score: 2, max: 3, right: 2, wrong: 0 });
  });

  it('takes one point off per wrong selection', () => {
    expect(scorePlusMinus(['a', 'b', 'x'], ['a', 'b', 'c']).score).toBe(1);
  });

  it('never goes below zero: 2 right and 3 wrong scores 0', () => {
    expect(scorePlusMinus(['a', 'b', 'x', 'y', 'z'], ['a', 'b', 'c'])).toMatchObject({ score: 0, right: 2, wrong: 3 });
  });

  it('scores nothing selected as 0 and ignores a repeated selection', () => {
    expect(scorePlusMinus([], [1, 2]).score).toBe(0);
    expect(scorePlusMinus([1, 1], [1, 2]).score).toBe(1);
  });
});

describe('single-answer items', () => {
  it('scores 1 for the correct choice, 0 for a wrong one or none', () => {
    expect(scoreSingle(2, 2)).toEqual({ score: 1, max: 1 });
    expect(scoreSingle(1, 2).score).toBe(0);
    expect(scoreSingle(null, 2).score).toBe(0);
  });
});

describe('Re-order Paragraphs', () => {
  const correct = ['A', 'B', 'C', 'D'];

  it('gives n - 1 for the right order', () => {
    expect(scoreAdjacentPairs(['A', 'B', 'C', 'D'], correct)).toEqual({ score: 3, max: 3 });
  });

  it('gives one point per correct adjacent pair', () => {
    expect(scoreAdjacentPairs(['C', 'D', 'A', 'B'], correct).score).toBe(2);
    expect(scoreAdjacentPairs(['B', 'A', 'D', 'C'], correct).score).toBe(0);
    expect(scoreAdjacentPairs(['D', 'A', 'B', 'C'], correct).score).toBe(2);
  });

  it('has a maximum of 0 for an empty item', () => {
    expect(scoreAdjacentPairs([], [])).toEqual({ score: 0, max: 0 });
  });
});

describe('Fill in the Blanks', () => {
  it('gives one point per correct blank', () => {
    const result = scoreBlanks(['rise', 'fell', null], ['rise', 'fall', 'pulls'], EXACT);
    expect(result).toEqual({ score: 1, max: 3, correct: [true, false, false] });
  });

  it('scores a misspelled typed word 0', () => {
    expect(scoreBlanks(['glaceir'], ['glacier'], LOOSE).score).toBe(0);
  });

  it('ignores case and punctuation on typed blanks by default, and respects the settings', () => {
    expect(scoreBlanks(['Glacier,'], ['glacier'], LOOSE).score).toBe(1);
    expect(scoreBlanks(['Glacier'], ['glacier'], { caseSensitive: true, punctuationSensitive: false }).score).toBe(0);
    expect(scoreBlanks(['glacier,'], ['glacier'], { caseSensitive: false, punctuationSensitive: true }).score).toBe(0);
  });

  it('scores an empty or missing response 0', () => {
    expect(scoreBlanks(['  ', undefined as unknown as null], ['a', 'b'], LOOSE).score).toBe(0);
  });
});

describe('Write from Dictation', () => {
  const sentence = 'The library closes early on public holidays.';
  const typed = (config: typeof defaultConfig) => ({
    orderSensitive: config.wfdOrderSensitive,
    caseSensitive: config.typedAnswersCaseSensitive,
    punctuationSensitive: config.typedAnswersPunctuationSensitive,
  });
  const defaults = typed(defaultConfig);

  it('gives one point per correctly spelled word', () => {
    expect(scoreDictation('the library closes early on public holidays', sentence, defaults)).toEqual({
      score: 7,
      max: 7,
      missed: [],
    });
  });

  it('scores a misspelled or missing word 0 and does not penalise extra words', () => {
    const result = scoreDictation('The libary closes very early on public', sentence, defaults);
    expect(result.score).toBe(5);
    expect(result.missed).toEqual(['library', 'holidays']);
  });

  it('credits a repeated word only as often as the sentence has it', () => {
    expect(scoreDictation('the the the', 'the cat saw the dog', defaults).score).toBe(2);
  });

  it('word order: ignored by default, enforced when the setting is on', () => {
    const scrambled = 'holidays public on early closes library the';
    expect(scoreDictation(scrambled, sentence, { ...defaults, orderSensitive: false }).score).toBe(7);
    expect(scoreDictation(scrambled, sentence, { ...defaults, orderSensitive: true }).score).toBe(1);
  });

  it('order-sensitive scoring still credits every word that is in sequence', () => {
    const ordered = { ...defaults, orderSensitive: true };
    expect(scoreDictation('the library closes early on public holidays', sentence, ordered).score).toBe(7);
    expect(scoreDictation('library the closes on early holidays', sentence, ordered)).toMatchObject({ score: 4 });
    expect(scoreDictation('early the library closes', sentence, ordered).score).toBe(3);
    expect(scoreDictation('', sentence, ordered).score).toBe(0);
  });

  it('case: ignored by default, enforced when the setting is on', () => {
    expect(scoreDictation('the Library', 'The library', { ...defaults, caseSensitive: false }).score).toBe(2);
    expect(scoreDictation('the Library', 'The library', { ...defaults, caseSensitive: true }).score).toBe(0);
  });

  it('punctuation: ignored by default, enforced when the setting is on', () => {
    expect(scoreDictation('holidays', sentence, { ...defaults, punctuationSensitive: false }).score).toBe(1);
    expect(scoreDictation('holidays', sentence, { ...defaults, punctuationSensitive: true }).score).toBe(0);
  });
});

describe('Answer Short Question', () => {
  it('scores 1 when an accepted answer is said as a whole word or phrase', () => {
    expect(scoreShortAnswer('A decade.', ['decade'])).toEqual({ score: 1, max: 1 });
    expect(scoreShortAnswer("It's the north pole", ['North Pole', 'Arctic']).score).toBe(1);
  });

  it('scores 0 for a wrong word, part of a word, or silence', () => {
    expect(scoreShortAnswer('a century', ['decade']).score).toBe(0);
    expect(scoreShortAnswer('decadent', ['decade']).score).toBe(0);
    expect(scoreShortAnswer('', ['decade', '']).score).toBe(0);
  });
});

describe('text helpers', () => {
  it('tokenises with and without case and punctuation', () => {
    expect(tokens('"Hello," she said - twice!', LOOSE)).toEqual(['hello', 'she', 'said', 'twice']);
    expect(tokens('Hello, World', EXACT)).toEqual(['Hello,', 'World']);
  });

  it('splits sentences at end punctuation but not inside numbers', () => {
    expect(sentences('Rain fell 3.5 times. "Why?" Nobody knew! ...')).toEqual(['Rain fell 3.5 times.', '"Why?"', 'Nobody knew!']);
  });

  it('stems common endings and keeps short words whole', () => {
    expect(['glaciers', 'melting', 'melted', 'boxes', 'bus', 'red'].map(stem)).toEqual(['glacier', 'melt', 'melt', 'box', 'bus', 'red']);
    expect(contentStems('The glaciers are a melting I')).toEqual(['glacier', 'melt']);
  });
});
