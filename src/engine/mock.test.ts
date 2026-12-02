import { describe, expect, it } from 'vitest';
import mocks from '../../content/mocks.json';
import type { MockPlan } from '../content/pools.ts';
import { testSpec } from '../spec/index.ts';
import {
  advance,
  composeMock,
  currentSlot,
  deadlineOf,
  enter,
  mayTranscribe,
  newRun,
  positionsToClose,
  resumeAction,
  SCORED_ITEMS_PER_MOCK,
  scoredCount,
  sharedMinutes,
  type MockRun,
} from './mock.ts';

const plan = mocks as MockPlan;
const START = '2026-12-02T09:00:00.000Z';

function runOf(index = 0): MockRun {
  const set = plan.mocks[index]!;
  return newRun(set.id, composeMock(set, index), START);
}

/** Moves a run to the first question of a type, answering everything before it. */
function skipTo(run: MockRun, type: string): MockRun {
  const target = run.slots.findIndex((slot) => slot.type === type);
  let next = run;
  while (next.position < target) next = advance(next, [next.position], START);
  return next;
}

describe('composeMock', () => {
  it.each(plan.mocks.map((set, index) => [set.id, index] as const))('%s has 65–75 questions, each type within its range, in test order', (_id, index) => {
    const slots = composeMock(plan.mocks[index]!, index);
    expect(scoredCount(slots)).toBe(SCORED_ITEMS_PER_MOCK);
    expect(slots.length).toBeGreaterThanOrEqual(testSpec.test.totalQuestions.min);
    expect(slots.length).toBeLessThanOrEqual(testSpec.test.totalQuestions.max);
    expect(slots[0]!.type).toBe('personal-introduction');

    const order = testSpec.items.map((item) => item.id);
    const positions = slots.map((slot) => order.indexOf(slot.type));
    expect(positions).toEqual(positions.toSorted((a, b) => a - b));

    for (const item of testSpec.items) {
      const n = slots.filter((slot) => slot.type === item.id).length;
      expect(n).toBeGreaterThanOrEqual(item.countPerMock.min);
      expect(n).toBeLessThanOrEqual(item.countPerMock.max);
    }
    const reserved = new Set(Object.values(plan.mocks[index]!.items).flat());
    for (const slot of slots.slice(1)) expect(reserved.has(slot.itemId)).toBe(true);
  });

  it('is the same every time, and the five mocks differ in their mix', () => {
    expect(composeMock(plan.mocks[2]!, 2)).toEqual(composeMock(plan.mocks[2]!, 2));
    const mixes = plan.mocks.map((set, i) => composeMock(set, i).map((slot) => slot.type).join());
    expect(new Set(mixes).size).toBeGreaterThan(1);
  });

  it('refuses a set without enough items of a type', () => {
    expect(() => composeMock({ id: 'thin', items: { 'read-aloud': ['ra-001'] } }, 0)).toThrow(/only 1 read-aloud/);
  });
});

describe('sharedMinutes', () => {
  it('sits inside the part range, minus Summarize Spoken Text’s own 10 minutes for Listening', () => {
    const slots = runOf().slots;
    const reading = sharedMinutes(slots, 'reading');
    expect(reading).toBeGreaterThanOrEqual(23);
    expect(reading).toBeLessThanOrEqual(30);
    const listening = sharedMinutes(slots, 'listening');
    expect(listening).toBeGreaterThanOrEqual(31 - 10);
    expect(listening).toBeLessThanOrEqual(39 - 10);
  });

  it('gives the most time to a part with the most questions', () => {
    const most = testSpec.items
      .filter((item) => item.part === 'reading')
      .flatMap((item) => Array.from({ length: item.countPerMock.max }, () => ({ type: item.id, itemId: 'x', part: item.part })));
    expect(sharedMinutes(most, 'reading')).toBe(30);
    expect(sharedMinutes(most.slice(0, 1), 'reading')).toBe(23);
  });
});

describe('a mock run', () => {
  it('starts each timer when its first question is shown, and keeps it across questions', () => {
    let run = skipTo(runOf(), 'summarize-written-text');
    run = enter(run, 1_000);
    expect(deadlineOf(run)).toBe(1_000 + 600_000);
    expect(enter(run, 9_999)).toBe(run);

    run = skipTo(run, 'fib-dropdown');
    expect(run.deadlines.item).toBeUndefined();
    expect(deadlineOf(run)).toBeNull();
    run = enter(run, 50_000);
    const readingEnds = 50_000 + sharedMinutes(run.slots, 'reading') * 60_000;
    expect(deadlineOf(run)).toBe(readingEnds);
    run = enter(advance(run, [run.position], START), 80_000);
    expect(deadlineOf(run)).toBe(readingEnds);
  });

  it('gives Summarize Spoken Text its own 10 minutes, then starts the Listening timer after it', () => {
    let run = enter(skipTo(runOf(), 'summarize-spoken-text'), 0);
    expect(deadlineOf(run)).toBe(600_000);
    expect(run.deadlines.listening).toBeUndefined();
    run = enter(advance(run, [run.position], START), 700_000);
    expect(deadlineOf(run)).toBe(700_000 + sharedMinutes(run.slots, 'listening') * 60_000);
  });

  it('closes only the current question while there is time; when the section time is up, every question left in it', () => {
    let run = enter(skipTo(runOf(), 'fib-dropdown'), 0);
    const ends = deadlineOf(run)!;
    expect(positionsToClose(run, ends - 1)).toEqual([run.position]);
    const closing = positionsToClose(run, ends);
    expect(closing.every((p) => run.slots[p]!.part === 'reading')).toBe(true);
    expect(closing).toHaveLength(run.slots.filter((slot) => slot.part === 'reading').length);
    run = advance(run, closing, START);
    expect(currentSlot(run)?.part).toBe('listening');
  });

  it('never times out a question on its own clock early: a writing item closes alone', () => {
    const run = enter(skipTo(runOf(), 'write-essay'), 0);
    expect(positionsToClose(run, 10 ** 12)).toEqual([run.position]);
  });

  it('only moves forwards, and finishes after the last question', () => {
    let run = runOf();
    const seen: number[] = [];
    while (run.status === 'in-progress') {
      seen.push(run.position);
      run = advance(enter(run, 0), [run.position], '2026-12-02T11:00:00.000Z');
    }
    expect(seen).toEqual(run.slots.map((_, i) => i));
    expect(run.status).toBe('finished');
    expect(run.finishedAt).toBe('2026-12-02T11:00:00.000Z');
    expect(currentSlot(run)).toBeNull();
    expect(positionsToClose(run, 0)).toEqual([]);
    expect(enter(run, 0)).toBe(run);
    expect(deadlineOf(run)).toBeNull();
  });

  it('after a reload: a recording that had started is forfeited; a typed or objective question carries on', () => {
    const run = runOf();
    expect(resumeAction(run)).toBe('continue');
    expect(resumeAction(enter(run, 0))).toBe('forfeit');
    expect(resumeAction(enter(skipTo(run, 'write-essay'), 0))).toBe('continue');
    expect(resumeAction(enter(skipTo(run, 'write-from-dictation'), 0))).toBe('continue');
  });

  it('drops the draft when it moves on', () => {
    const run = { ...enter(skipTo(runOf(), 'fib-dropdown'), 0), draft: { kind: 'blanks', values: ['x'] } };
    expect(advance(run, [run.position], START).draft).toBeUndefined();
  });

  it('holds transcription back until Part 1 is over', () => {
    const run = runOf();
    expect(mayTranscribe(run)).toBe(false);
    expect(mayTranscribe(skipTo(run, 'fib-dropdown'))).toBe(true);
    expect(mayTranscribe({ ...run, status: 'finished' })).toBe(true);
  });
});
