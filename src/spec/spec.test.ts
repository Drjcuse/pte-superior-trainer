import { describe, expect, it } from 'vitest';
import { itemSpec, itemsInPart, scoredItems, testSpec } from './index.ts';

describe('test spec (post-August-2025 format)', () => {
  it('has 22 scored item types plus the unscored Personal Introduction', () => {
    expect(scoredItems).toHaveLength(22);
    expect(testSpec.test.scoredItemTypes).toBe(22);
    expect(itemSpec('personal-introduction').skills).toEqual([]);
  });

  it('splits the item types 9 / 5 / 8 across the three parts', () => {
    const scoredIn = (part: Parameters<typeof itemsInPart>[0]) =>
      itemsInPart(part).filter((i) => i.scoring.method !== 'unscored').length;
    expect(scoredIn('speaking-writing')).toBe(9);
    expect(scoredIn('reading')).toBe(5);
    expect(scoredIn('listening')).toBe(8);
  });

  it('can build a test inside the 65-75 question range', () => {
    const min = scoredItems.reduce((n, i) => n + i.countPerMock.min, 0);
    const max = scoredItems.reduce((n, i) => n + i.countPerMock.max, 0);
    expect(min).toBeLessThanOrEqual(testSpec.test.totalQuestions.max);
    expect(max).toBeGreaterThanOrEqual(testSpec.test.totalQuestions.min);
  });

  it('uses the current skill mapping, not the pre-2025 one', () => {
    expect(itemSpec('read-aloud').skills).toEqual(['speaking']);
    expect(itemSpec('answer-short-question').skills).toEqual(['listening']);
    expect(itemSpec('fib-dropdown').skills).toEqual(['reading']);
    expect(itemSpec('fib-drag-drop').skills).toEqual(['reading']);
    expect(itemSpec('fib-listening').skills).toEqual(['listening']);
    expect(itemSpec('repeat-sentence').skills).toEqual(['listening', 'speaking']);
    expect(itemSpec('write-from-dictation').skills).toEqual(['listening', 'writing']);
  });

  it('plays a tone before every recording except Answer Short Question', () => {
    const recorded = testSpec.items.filter((i) => i.recording);
    expect(recorded).toHaveLength(8);
    expect(recorded.filter((i) => !i.recording?.tone).map((i) => i.id)).toEqual(['answer-short-question']);
  });

  it('carries the current trait maxima', () => {
    const max = (id: Parameters<typeof itemSpec>[0]) => itemSpec(id).scoring.rawMax;
    expect(max('repeat-sentence')).toBe(13);
    expect(max('describe-image')).toBe(16);
    expect(max('summarize-written-text')).toBe(9);
    expect(max('write-essay')).toBe(26);
    expect(max('summarize-spoken-text')).toBe(12);
  });

  it('human-reviews Content on exactly the seven open tasks', () => {
    const reviewed = testSpec.items
      .filter((i) => i.scoring.traits.some((t) => t.id === 'content' && t.humanReviewed))
      .map((i) => i.abbr);
    expect(reviewed).toEqual(['DI', 'RL', 'SGD', 'RTS', 'SWT', 'WE', 'SST']);
  });

  it('holds the writing form bands', () => {
    expect(itemSpec('summarize-written-text').scoring.form).toMatchObject({
      singleSentence: true,
      bands: [{ score: 1, minWords: 5, maxWords: 75 }],
    });
    expect(itemSpec('write-essay').scoring.form?.bands).toEqual([
      { score: 2, minWords: 200, maxWords: 300 },
      { score: 1, minWords: 120, maxWords: 199 },
      { score: 1, minWords: 301, maxWords: 380 },
    ]);
    expect(itemSpec('summarize-spoken-text').scoring.form?.bands).toEqual([
      { score: 2, minWords: 50, maxWords: 70 },
      { score: 1, minWords: 40, maxWords: 49 },
      { score: 1, minWords: 71, maxWords: 100 },
    ]);
  });
});
