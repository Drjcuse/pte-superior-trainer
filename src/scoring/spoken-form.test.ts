import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import { scoreReadAloudContent, scoreRepeatSentenceContent } from './alignment.ts';
import { cardinal, numberWords, spokenWords } from './spoken-form.ts';

describe('numbers in words', () => {
  it.each([
    [0, 'zero'],
    [7, 'seven'],
    [15, 'fifteen'],
    [40, 'forty'],
    [42, 'forty two'],
    [100, 'one hundred'],
    [305, 'three hundred five'],
    [1200, 'one thousand two hundred'],
    [3_000_000, 'three million'],
    [2_500_000_017, 'two billion five hundred million seventeen'],
  ])('%i', (n, words) => {
    expect(cardinal(n).join(' ')).toBe(words);
  });

  it.each([
    ['15th', 'fifteenth'],
    ['1st', 'first'],
    ['2nd', 'second'],
    ['3rd', 'third'],
    ['5th', 'fifth'],
    ['8th', 'eighth'],
    ['9th', 'ninth'],
    ['12th', 'twelfth'],
    ['20th', 'twentieth'],
    ['21st', 'twenty first'],
    ['100th', 'one hundredth'],
    ['2', 'two'],
    ['1,500', 'one thousand five hundred'],
    ['2.5', 'two point five'],
    ['1990', 'nineteen ninety'],
    ['1905', 'nineteen oh five'],
    ['1900', 'nineteen hundred'],
    ['2005', 'two thousand five'],
    ['2024', 'twenty twenty four'],
    ['3000', 'three thousand'],
  ])('%s', (token, words) => {
    expect(numberWords(token)?.join(' ')).toBe(words);
  });

  it('leaves words that are not numbers alone', () => {
    expect(numberWords('ten')).toBeUndefined();
    expect(numberWords('15x')).toBeUndefined();
  });
});

describe('spokenWords', () => {
  it('splits hyphenated words and spells out numbers and per cent', () => {
    expect(spokenWords('A long-term rise of 5% since the 15th century.')).toEqual(
      ['a', 'long', 'term', 'rise', 'of', 'five', 'per', 'cent', 'since', 'the', 'fifteenth', 'century'],
    );
    expect(spokenWords('five percent')).toEqual(['five', 'per', 'cent']);
  });

  it('drops "and" only inside a number', () => {
    expect(spokenWords('one hundred and twenty')).toEqual(spokenWords('120'));
    expect(spokenWords('bread and butter')).toEqual(['bread', 'and', 'butter']);
    expect(spokenWords('and two')).toEqual(['and', 'two']);
    expect(spokenWords('two and')).toEqual(['two', 'and']);
  });
});

describe('transcripts that write numbers and hyphens differently', () => {
  const config = defaultConfig;

  it('a perfect Read Aloud scores full Content whatever the recogniser writes', () => {
    const passage = 'By the fifteenth century, two long-term trends had cut costs by ten per cent.';
    const result = scoreReadAloudContent(passage, 'By the 15th century 2 long term trends had cut costs by 10%', config);
    expect(result.errors).toBe(0);
    expect(result.score).toBe(result.max);
    expect(result.max).toBe(14);
  });

  it('a perfect Repeat Sentence scores 3', () => {
    const result = scoreRepeatSentenceContent('The seminar lasts two hours on the first-year course.', 'the seminar lasts 2 hours on the first year course', config);
    expect(result.score).toBe(3);
  });

  it('still counts a wrong number as an error', () => {
    const result = scoreRepeatSentenceContent('The seminar lasts two hours.', 'the seminar lasts 3 hours', config);
    expect(result.score).toBe(2);
    expect(result.errors).toBe(1);
  });
});
