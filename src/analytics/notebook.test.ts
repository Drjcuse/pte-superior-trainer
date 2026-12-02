import { describe, expect, it } from 'vitest';
import type { ContentItem } from '../content/schemas.ts';
import { addDays, dueEntries, fileMistakes, findMistakes, LEARNED_BOX, review, type NotebookEntry } from './notebook.ts';

const LOOSE = { caseSensitive: false, punctuationSensitive: false, orderSensitive: false };
const wfd = {
  id: 'wfd-x',
  type: 'write-from-dictation',
  difficulty: 'B2',
  topic: 'education',
  audio: { voice: 'uk-female', speed: 1, text: 'All assignments must be submitted before the end of term.' },
} as ContentItem<'write-from-dictation'>;
const fib = {
  id: 'fib-x',
  type: 'fib-listening',
  difficulty: 'C1',
  topic: 'education',
  audio: { voice: 'uk-male', speed: 1, text: 'Before we begin, a few {{practical}} points. Attendance is {{compulsory}}, as you know.' },
} as ContentItem<'fib-listening'>;

describe('findMistakes', () => {
  it('pairs each missed dictation word with what was typed in its place, in context', () => {
    const mistakes = findMistakes(wfd, 'All assignment must be submited before end of term', LOOSE);
    expect(mistakes.map(({ heard, typed }) => [heard, typed])).toEqual([
      ['assignments', 'assignment'],
      ['submitted', 'submited'],
      ['the', null],
    ]);
    expect(mistakes[0]).toMatchObject({ key: 'wfd-x#1', itemId: 'wfd-x', type: 'write-from-dictation', context: 'All _____ must be submitted before the end of term.' });
  });

  it('finds nothing in a perfect answer, and the whole sentence in an empty one', () => {
    expect(findMistakes(wfd, 'all assignments must be submitted before the end of term', LOOSE)).toEqual([]);
    expect(findMistakes(wfd, '', LOOSE)).toHaveLength(10);
    expect(findMistakes(wfd, ['not', 'text'], LOOSE)).toHaveLength(10);
  });

  it('logs each wrong or empty blank with its own sentence', () => {
    const mistakes = findMistakes(fib, ['practical', ' compulsary '], LOOSE);
    expect(mistakes).toEqual([
      { key: 'fib-x#gap1', itemId: 'fib-x', type: 'fib-listening', heard: 'compulsory', typed: 'compulsary', context: 'Attendance is _____, as you know.' },
    ]);
    expect(findMistakes(fib, [null, ''], LOOSE).map((m) => [m.typed, m.context])).toEqual([
      [null, 'Before we begin, a few _____ points.'],
      [null, 'Attendance is _____, as you know.'],
    ]);
    expect(findMistakes(fib, 'a string', LOOSE)).toHaveLength(2);
  });
});

const entry = (over: Partial<NotebookEntry> = {}): NotebookEntry => ({
  key: 'k',
  itemId: 'wfd-x',
  type: 'write-from-dictation',
  heard: 'submitted',
  typed: 'submited',
  context: '…',
  box: 1,
  due: '2026-12-02',
  updatedAt: '2026-12-02T10:00:00.000Z',
  misses: 1,
  reviews: 0,
  ...over,
});

describe('the notebook schedule', () => {
  it('files a new word in box 1 due today, and sends a learned word back to box 1', () => {
    const [mistake] = findMistakes(wfd, 'All assignment must be submitted before the end of term', LOOSE);
    const now = '2026-12-05T08:00:00.000Z';
    expect(fileMistakes([undefined], [mistake!], now)[0]).toMatchObject({ box: 1, due: '2026-12-05', misses: 1, reviews: 0 });
    expect(fileMistakes([entry({ box: LEARNED_BOX, misses: 2, reviews: 4 })], [mistake!], now)[0]).toMatchObject({ box: 1, misses: 3, reviews: 4 });
  });

  it('moves a right answer up a box with a longer wait, and a wrong one to box 1 for tomorrow', () => {
    const now = '2026-12-02T10:00:00.000Z';
    expect(review(entry({ box: 1 }), 'Submitted', now, LOOSE)).toMatchObject({ correct: true, entry: { box: 2, due: '2026-12-03', reviews: 1, misses: 1 } });
    expect(review(entry({ box: 3 }), 'submitted', now, LOOSE).entry).toMatchObject({ box: 4, due: '2026-12-06' });
    expect(review(entry({ box: 5 }), 'submitted', now, LOOSE).entry).toMatchObject({ box: LEARNED_BOX, due: '2026-12-18' });
    expect(review(entry({ box: LEARNED_BOX }), 'submitted', now, LOOSE).entry.box).toBe(LEARNED_BOX);
    expect(review(entry({ box: 4 }), 'submited', now, LOOSE)).toMatchObject({ correct: false, entry: { box: 1, due: '2026-12-03', misses: 2 } });
  });

  it('lists the words due, oldest first, leaving out learned and future ones', () => {
    const list = [
      entry({ key: 'a', due: '2026-12-02', box: 2 }),
      entry({ key: 'b', due: '2026-12-01', box: 3 }),
      entry({ key: 'c', due: '2026-12-02', box: 1 }),
      entry({ key: 'd', due: '2026-12-09' }),
      entry({ key: 'e', due: '2026-11-01', box: LEARNED_BOX }),
      entry({ key: 'f', due: '2026-12-02', box: 1 }),
    ];
    expect(dueEntries(list, '2026-12-02T23:00:00.000Z').map((e) => e.key)).toEqual(['b', 'c', 'f', 'a']);
  });

  it('adds days across a month end', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
