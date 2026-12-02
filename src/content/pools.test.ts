import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkMockPlan, DRILL_MINIMUM, drillPool, MOCK_COUNT, reservedIds, reserveMocks, type MockPlan } from './pools.ts';
import { CONTENT_TYPE_IDS, type ContentItem } from './schemas.ts';

const root = join(import.meta.dirname, '..', '..', 'content');
const bank: ContentItem[] = readdirSync(root)
  .filter((dir) => statSync(join(root, dir)).isDirectory())
  .flatMap((dir) => readdirSync(join(root, dir)).flatMap((name) => JSON.parse(readFileSync(join(root, dir, name), 'utf8')) as ContentItem[]));
const plan = JSON.parse(readFileSync(join(root, 'mocks.json'), 'utf8')) as MockPlan;

describe('the committed mock plan', () => {
  it('is valid: five mocks, counts in range, ids of the right type, drill pools at their minimum', () => {
    expect(checkMockPlan(plan, bank)).toEqual([]);
    expect(plan.mocks).toHaveLength(MOCK_COUNT);
  });

  it('no item is in two mocks', () => {
    const ids = plan.mocks.flatMap((mock) => Object.values(mock.items).flat());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('no mock item is in a drill pool, and every other item is', () => {
    const reserved = reservedIds(plan);
    const pool = drillPool(bank, plan);
    expect(pool.filter((item) => reserved.has(item.id))).toEqual([]);
    expect(pool.length + reserved.size).toBe(bank.length);
    for (const type of CONTENT_TYPE_IDS) expect(pool.filter((item) => item.type === type).length).toBeGreaterThanOrEqual(DRILL_MINIMUM[type]);
  });

  it('keeps the seed items (opened by the end-to-end tests) in the drill pool', () => {
    const reserved = reservedIds(plan);
    expect([...reserved].filter((id) => id.endsWith('-001'))).toEqual([]);
  });

  it('is what reserveMocks builds from the bank, so it is reproducible', () => {
    const seeds = new Set(
      readdirSync(root)
        .filter((dir) => statSync(join(root, dir)).isDirectory())
        .flatMap((dir) => (JSON.parse(readFileSync(join(root, dir, 'seed.json'), 'utf8')) as ContentItem[]).map((item) => item.id)),
    );
    expect(reserveMocks(bank, seeds)).toEqual(plan);
  });
});

describe('checkMockPlan', () => {
  const one = (items: MockPlan['mocks'][number]['items']): MockPlan => ({ mocks: [{ id: 'mock-1', items }] });

  it('reports a wrong mock count, unknown ids, wrong types, reuse and counts out of range', () => {
    const errors = checkMockPlan(one({ 'read-aloud': ['ra-001', 'nope', 'rs-001', 'ra-001'] }), bank);
    expect(errors).toContain('mocks.json: expected 5 mocks, found 1');
    expect(errors).toContain('mock-1: "nope" is not in the bank');
    expect(errors).toContain('mock-1: "rs-001" is repeat-sentence, listed under read-aloud');
    expect(errors).toContain('mock-1: "ra-001" is already reserved for mock-1');
    expect(errors.some((e) => e.startsWith('mock-1: 0 repeat-sentence items'))).toBe(true);
  });

  it('reports a drill pool left under its minimum', () => {
    const all = bank.filter((item) => item.type === 'write-essay').map((item) => item.id);
    expect(checkMockPlan(one({ 'write-essay': all }), bank)).toContain('write-essay: 0 items left for drills, the minimum is 25');
  });
});
