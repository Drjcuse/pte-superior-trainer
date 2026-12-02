import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import { checkpointDates, EMPTY_PLAN, officialResults, validScores } from './plan.ts';
import { breakdown, calibration, costliest, errorLog, NO_OFFSET, skillEstimates, weakest, type RunEstimate, type ScoredAttempt } from './stats.ts';

const a = (over: Partial<ScoredAttempt>): ScoredAttempt => ({ itemId: 'x', type: 'mc-single-reading', at: '2026-12-01T00:00:00Z', score: 1, max: 1, ...over });

describe('errorLog and weakest', () => {
  const attempts = [
    a({ type: 'repeat-sentence', score: 5, max: 13, traits: { content: { score: 1, max: 3 }, pronunciation: { score: 2, max: 5 }, 'oral-fluency': { score: 2, max: 5 } } }),
    a({ type: 'repeat-sentence', score: 9, max: 13, traits: { content: { score: 3, max: 3 }, pronunciation: { score: 3, max: 5 }, 'oral-fluency': { score: 2, max: 5 } } }),
    a({ type: 'mc-single-reading', score: 0, max: 1 }),
    a({ type: 'mc-single-reading', score: 1, max: 1 }),
    a({ type: 'write-from-dictation', score: 9, max: 10, traits: {} }),
    a({ type: 'describe-image', score: null, max: null }),
    a({ type: 'read-aloud', score: 0, max: 0 }),
  ];

  it('totals points per type and per trait, ignoring unscored attempts', () => {
    const log = errorLog(attempts);
    const rs = log.find((row) => row.type === 'repeat-sentence')!;
    expect(rs).toMatchObject({ attempts: 2, points: { score: 14, max: 26 }, traits: { content: { score: 4, max: 6 }, 'oral-fluency': { score: 4, max: 10 } } });
    expect(log.map((row) => row.type)).not.toContain('describe-image');
  });

  it('keeps only the newest attempts of each type', () => {
    const many = [a({ at: '2026-12-01', score: 0 }), a({ at: '2026-12-03', score: 1 }), a({ at: '2026-12-02', score: 1 })];
    expect(errorLog(many, 2)[0]!.points).toEqual({ score: 2, max: 2 });
  });

  it('ranks trait pairs (or whole types without traits) weakest first, more evidence first on ties', () => {
    const weak = weakest(errorLog(attempts));
    expect(weak.map((w) => `${w.type}:${w.trait}`)).toEqual([
      'repeat-sentence:oral-fluency',
      'repeat-sentence:pronunciation',
      'mc-single-reading:null',
      'repeat-sentence:content',
      'write-from-dictation:null',
    ]);
    expect(weakest(errorLog(attempts), 2)).toHaveLength(2);
  });
});

describe('a mock’s breakdown', () => {
  const run = [
    a({ itemId: 'ra-1', type: 'read-aloud', position: 1, score: 40, max: 60 }),
    a({ itemId: 'swt-1', type: 'summarize-written-text', position: 9, score: 2, max: 9 }),
    a({ itemId: 'mcs-1', type: 'mc-single-reading', position: 20, score: 1, max: 1 }),
    a({ itemId: 'rs-1', type: 'repeat-sentence', position: 3, score: null, max: null }),
    a({ itemId: 'rs-2', type: 'repeat-sentence', position: 4, score: 10, max: 13 }),
    a({ itemId: 'ra-2', type: 'read-aloud', position: 2, score: 53, max: 60 }),
  ];

  it('ranks the questions by raw points lost, then by the share lost', () => {
    expect(costliest(run).map((row) => [row.itemId, row.lost, row.max])).toEqual([
      ['ra-1', 20, 60],
      ['swt-1', 7, 9],
      ['ra-2', 7, 60],
      ['rs-2', 3, 13],
    ]);
    expect(costliest(run, 1)).toHaveLength(1);
  });

  it('counts questions and scored questions per type', () => {
    expect(breakdown(run).find((row) => row.type === 'repeat-sentence')).toEqual({ type: 'repeat-sentence', questions: 2, scored: 1, points: { score: 10, max: 13 } });
  });

  it('turns attempts into skill estimates, offsets included', () => {
    const plain = skillEstimates([a({ type: 'mc-single-reading', score: 1, max: 2 })], defaultConfig);
    expect(plain.reading?.scaled).toBe(50);
    expect(skillEstimates([a({ score: null })], defaultConfig).reading).toBeNull();
    expect(skillEstimates([a({ type: 'mc-single-reading', score: 1, max: 2 })], defaultConfig, { ...NO_OFFSET, reading: 7 }).reading?.scaled).toBe(57);
  });
});

describe('calibration', () => {
  const est = (scaled: number | null) => (scaled === null ? null : { score: 0, max: 1, items: 1, share: 0, scaled });
  const run = (runId: number, at: string, l: number | null, s: number): RunEstimate => ({
    runId,
    mockId: `mock-${runId}`,
    at,
    estimates: { listening: est(l), reading: est(60), writing: est(70), speaking: est(s), overall: est(60) },
  });
  const runs = [run(1, '2026-11-01T10:00:00Z', 50, 60), run(2, '2026-11-20T10:00:00Z', 55, 70), run(3, '2026-11-28T10:00:00Z', null, 74)];
  const official = (date: string, speaking: number) => ({ date, scores: { listening: 60, reading: 62, writing: 75, speaking } });

  it('pairs each official result with the latest mock up to 14 days before it, and averages official minus estimate', () => {
    const { offsets, pairs } = calibration([official('2026-11-21', 76), official('2026-11-28', 80)], runs);
    expect(pairs.map((p) => p.run.runId)).toEqual([2, 3]);
    expect(pairs[0]!.differences).toEqual({ listening: 5, reading: 2, writing: 5, speaking: 6 });
    expect(pairs[1]!.differences.listening).toBeNull();
    expect(offsets).toEqual({ listening: 5, reading: 2, writing: 5, speaking: 6 });
  });

  it('ignores an official result with no mock in its window, and gives zero offsets with no pairs', () => {
    expect(calibration([official('2026-12-30', 80)], runs)).toEqual({ offsets: NO_OFFSET, pairs: [] });
    expect(calibration([official('2026-10-31', 80)], runs).pairs).toEqual([]);
  });
});

describe('the plan', () => {
  it('places the midpoint halfway and the final-week checkpoint seven days before the test', () => {
    expect(checkpointDates({ ...EMPTY_PLAN, startDate: '2026-12-01', testDate: '2027-02-01' })).toEqual({
      start: '2026-12-01',
      midpoint: '2027-01-01',
      'final-week': '2027-01-25',
    });
    expect(checkpointDates({ ...EMPTY_PLAN, startDate: '2026-12-01', testDate: '2026-12-04' })['final-week']).toBe('2026-12-01');
    expect(checkpointDates({ ...EMPTY_PLAN, startDate: '2026-12-01' })).toEqual({ start: '2026-12-01', midpoint: null, 'final-week': null });
    expect(checkpointDates({ ...EMPTY_PLAN, startDate: '2026-12-09', testDate: '2026-12-01' }).midpoint).toBeNull();
  });

  it('lists official results by date and checks scores are whole numbers from 10 to 90', () => {
    const scores = { listening: 60, reading: 62, writing: 75, speaking: 80 };
    const plan = { ...EMPTY_PLAN, results: { 'final-week': { date: '2027-01-25', scores }, start: { date: '2026-12-01', scores } } };
    expect(officialResults(plan).map((r) => r.date)).toEqual(['2026-12-01', '2027-01-25']);
    expect(validScores(scores)).toBe(true);
    expect(validScores({ ...scores, speaking: 91 })).toBe(false);
    expect(validScores({ ...scores, speaking: 70.5 })).toBe(false);
    expect(validScores({ listening: 60 })).toBe(false);
  });
});
