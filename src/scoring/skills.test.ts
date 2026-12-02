import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import { estimateSkills, skillContributions, type ItemResult } from './skills.ts';

const raw = { ...defaultConfig, skillPooling: 'raw-points' as const };

// One long Read Aloud done badly and one short Repeat Sentence done perfectly.
const results: ItemResult[] = [
  { type: 'read-aloud', score: 10, max: 50 }, // speaking only
  { type: 'repeat-sentence', score: 13, max: 13 }, // listening + speaking
  { type: 'write-from-dictation', score: 4, max: 8 }, // listening + writing
  { type: 'personal-introduction', score: 0, max: 0 }, // unscored
];

describe('skill estimates, item-mean pooling (default)', () => {
  it('averages each item’s share of its own maximum, equally, in every skill the item maps to', () => {
    const estimates = estimateSkills(results, defaultConfig);
    // Speaking: (0.2 + 1) / 2 = 0.6 -> 10 + 0.6 * 80 = 58.
    expect(estimates.speaking).toEqual({ score: 23, max: 63, items: 2, share: 0.6, scaled: 58 });
    // Listening: (1 + 0.5) / 2 = 0.75 -> 70. Repeat Sentence counts in both Listening and Speaking.
    expect(estimates.listening).toMatchObject({ items: 2, share: 0.75, scaled: 70 });
    expect(estimates.writing).toMatchObject({ items: 1, share: 0.5, scaled: 50 });
    expect(estimates.reading).toBeNull();
    // Overall: (0.2 + 1 + 0.5) / 3, the unscored Personal Introduction left out.
    expect(estimates.overall?.items).toBe(3);
    expect(estimates.overall?.scaled).toBe(55);
  });

  it('is not dominated by an item with a large raw maximum, unlike raw pooling', () => {
    expect(estimateSkills(results, defaultConfig).speaking?.scaled).toBe(58);
    // Raw: 23 / 63 -> 10 + 0.365 * 80 = 39.
    expect(estimateSkills(results, raw).speaking).toMatchObject({ score: 23, max: 63, scaled: 39 });
  });

  it('leaves out items with no maximum, and gives no estimate without any', () => {
    expect(estimateSkills([{ type: 'read-aloud', score: 0, max: 0 }], defaultConfig).speaking).toBeNull();
    expect(estimateSkills([], defaultConfig).overall).toBeNull();
  });

  it('maps nothing right to 10 and everything right to 90', () => {
    expect(estimateSkills([{ type: 'mc-single-reading', score: 0, max: 1 }], defaultConfig).reading?.scaled).toBe(10);
    expect(estimateSkills([{ type: 'mc-single-reading', score: 1, max: 1 }], raw).reading?.scaled).toBe(90);
  });

  it('adds the per-skill calibration offset and stays inside the scale', () => {
    const one = [{ type: 'mc-single-reading' as const, score: 1, max: 2 }];
    const offset = (reading: number) => ({ ...defaultConfig, calibrationOffset: { ...defaultConfig.calibrationOffset, reading } });
    expect(estimateSkills(one, offset(-6)).reading?.scaled).toBe(44);
    expect(estimateSkills(one, offset(60)).reading?.scaled).toBe(90);
    expect(estimateSkills(one, offset(-60)).reading?.scaled).toBe(10);
    expect(estimateSkills(one, offset(-6)).overall?.scaled).toBe(50);
  });
});

describe('skillContributions', () => {
  it('splits each skill by item type: weight in the skill and the share earned, which sum to the estimate', () => {
    const speaking = skillContributions(results, 'item-mean').speaking;
    expect(speaking).toEqual([
      { type: 'read-aloud', items: 1, weight: 0.5, earned: 0.1 },
      { type: 'repeat-sentence', items: 1, weight: 0.5, earned: 0.5 },
    ]);
    expect(skillContributions(results, 'item-mean').reading).toEqual([]);
  });

  it('weighs by raw maximum under raw pooling', () => {
    const [ra, rs] = skillContributions(results, 'raw-points').speaking;
    expect(ra).toMatchObject({ type: 'read-aloud', weight: 50 / 63, earned: 10 / 63 });
    expect(rs).toMatchObject({ type: 'repeat-sentence', weight: 13 / 63, earned: 13 / 63 });
  });

  it('groups several items of one type', () => {
    const two = [
      { type: 'mc-single-reading' as const, score: 1, max: 1 },
      { type: 'mc-single-reading' as const, score: 0, max: 1 },
      { type: 'fib-dropdown' as const, score: 2, max: 4 },
    ];
    expect(skillContributions(two, 'item-mean').reading).toEqual([
      { type: 'mc-single-reading', items: 2, weight: 2 / 3, earned: 1 / 3 },
      { type: 'fib-dropdown', items: 1, weight: 1 / 3, earned: 1 / 6 },
    ]);
  });
});
