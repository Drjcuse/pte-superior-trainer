import { describe, expect, it } from 'vitest';
import { drillOrder, randomOrder, type PastAttempt } from './order.ts';

const items = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
const ids = (list: { id: string }[]) => list.map((item) => item.id);
const inOrder = <T>(list: readonly T[]) => [...list];
const attempt = (itemId: string, at: string, score: number | null, max: number | null = 10): PastAttempt => ({ itemId, at, score, max });

describe('drillOrder', () => {
  it('serves every unseen item first, then the weakest, then the oldest among equals', () => {
    const attempts = [
      attempt('b', '2026-12-01T10:00:00Z', 9),
      attempt('d', '2026-12-01T09:00:00Z', 4),
      attempt('e', '2026-12-01T08:00:00Z', 9),
      attempt('f', '2026-12-01T07:00:00Z', 4),
    ];
    expect(ids(drillOrder(items, attempts, inOrder))).toEqual(['a', 'c', 'f', 'd', 'e', 'b']);
  });

  it('judges an item by its latest attempt, and counts an unscored attempt as 0', () => {
    const attempts = [
      attempt('a', '2026-12-01T10:00:00Z', 10),
      attempt('a', '2026-12-01T09:00:00Z', 0),
      attempt('b', '2026-12-01T09:00:00Z', 2),
      attempt('c', '2026-12-01T09:30:00Z', null, null),
      attempt('d', '2026-12-01T09:00:00Z', 5, 0),
    ];
    expect(ids(drillOrder(items.slice(0, 4), attempts, inOrder))).toEqual(['d', 'c', 'b', 'a']);
  });

  it('breaks a full tie by id, and lets the caller arrange the unseen items', () => {
    const attempts = [attempt('b', '2026-12-01T09:00:00Z', 5), attempt('a', '2026-12-01T09:00:00Z', 5)];
    expect(ids(drillOrder(items.slice(0, 4), attempts, (unseen) => unseen.toReversed()))).toEqual(['d', 'c', 'a', 'b']);
  });
});

describe('randomOrder', () => {
  it('shuffles a copy and keeps every item', () => {
    const values = [0.1, 0.9, 0.5, 0.3, 0.7];
    let n = 0;
    const shuffled = randomOrder(items, () => values[n++ % values.length]!);
    expect(shuffled.toSorted((a, b) => a.id.localeCompare(b.id))).toEqual(items);
    expect(ids(shuffled)).not.toEqual(ids(items));
    expect(ids(items)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(randomOrder([])).toEqual([]);
  });
});
