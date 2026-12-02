import { itemSpec } from '../spec/index.ts';
import { CONTENT_TYPE_IDS, type ContentItem, type ContentTypeId } from './schemas.ts';

/**
 * The five mock exams use their own items, fixed in content/mocks.json, so nothing she
 * meets in a mock has been seen in a drill. Drill and targeted-drill pools are the bank
 * minus every reserved id.
 */

export const MOCK_COUNT = 5;

/** Drill-pool minimums from the build prompt. */
export const DRILL_MINIMUM: Record<ContentTypeId, number> = {
  'read-aloud': 60, 'repeat-sentence': 150, 'describe-image': 50, 'retell-lecture': 25, 'answer-short-question': 80,
  'summarize-group-discussion': 20, 'respond-to-situation': 30, 'summarize-written-text': 20, 'write-essay': 25,
  'fib-dropdown': 50, 'mc-multiple-reading': 25, 'reorder-paragraphs': 30, 'fib-drag-drop': 45, 'mc-single-reading': 25,
  'summarize-spoken-text': 15, 'mc-multiple-listening': 25, 'fib-listening': 25, 'highlight-correct-summary': 25,
  'mc-single-listening': 25, 'select-missing-word': 20, 'highlight-incorrect-words': 30, 'write-from-dictation': 150,
};

export interface MockSet {
  id: string;
  items: Partial<Record<ContentTypeId, string[]>>;
}

export interface MockPlan {
  mocks: MockSet[];
}

/** Every id reserved for a mock. */
export function reservedIds(plan: MockPlan): Set<string> {
  return new Set(plan.mocks.flatMap((mock) => Object.values(mock.items).flat()));
}

/** The items open to drills: everything not reserved for a mock. */
export function drillPool<T extends { id: string }>(items: readonly T[], plan: MockPlan): T[] {
  const reserved = reservedIds(plan);
  return items.filter((item) => !reserved.has(item.id));
}

/**
 * Problems with a mock plan: unknown ids, ids of the wrong type, an id in two mocks,
 * a count outside the spec's per-mock range, or a drill pool left under its minimum.
 */
export function checkMockPlan(plan: MockPlan, items: readonly ContentItem[]): string[] {
  const errors: string[] = [];
  const typeOf = new Map(items.map((item) => [item.id, item.type]));
  const usedIn = new Map<string, string>();
  if (plan.mocks.length !== MOCK_COUNT) errors.push(`mocks.json: expected ${MOCK_COUNT} mocks, found ${plan.mocks.length}`);
  for (const mock of plan.mocks) {
    for (const type of CONTENT_TYPE_IDS) {
      const ids = mock.items[type] ?? [];
      const { min, max } = itemSpec(type).countPerMock;
      if (ids.length < min || ids.length > max) errors.push(`${mock.id}: ${ids.length} ${type} items, the spec allows ${min}–${max}`);
      for (const id of ids) {
        const actual = typeOf.get(id);
        if (!actual) errors.push(`${mock.id}: "${id}" is not in the bank`);
        else if (actual !== type) errors.push(`${mock.id}: "${id}" is ${actual}, listed under ${type}`);
        const earlier = usedIn.get(id);
        if (earlier) errors.push(`${mock.id}: "${id}" is already reserved for ${earlier}`);
        usedIn.set(id, mock.id);
      }
    }
  }
  const pool = drillPool(items, plan);
  for (const type of CONTENT_TYPE_IDS) {
    const left = pool.filter((item) => item.type === type).length;
    if (left < DRILL_MINIMUM[type]) errors.push(`${type}: ${left} items left for drills, the minimum is ${DRILL_MINIMUM[type]}`);
  }
  return errors;
}

const DIFFICULTY_SHARE = { B2: 0.15, C1: 0.5, C2: 0.35 } as const;

/**
 * Builds a plan: for each type, the top of the per-mock range in every mock, picked so each
 * mock gets a similar difficulty mix (about 15/50/35 B2/C1/C2) and repeats topics as little
 * as possible. Items in `keep` (the seed items the end-to-end tests open) stay in the drill pool.
 * Deterministic: the same bank always gives the same plan.
 */
export function reserveMocks(items: readonly ContentItem[], keep: ReadonlySet<string>): MockPlan {
  const mocks: MockSet[] = Array.from({ length: MOCK_COUNT }, (_, i) => ({ id: `mock-${i + 1}`, items: {} }));
  // Topics already in each mock, across every type, so a mock is not dominated by one topic.
  const topicsIn: Map<string, number>[] = mocks.map(() => new Map());
  for (const type of CONTENT_TYPE_IDS) {
    const left = items.filter((item) => item.type === type && !keep.has(item.id)).toSorted((a, b) => a.id.localeCompare(b.id));
    const perMock = itemSpec(type).countPerMock.max;
    const chosen: ContentItem[][] = mocks.map(() => []);
    for (let slot = 0; slot < perMock; slot++) {
      for (let m = 0; m < MOCK_COUNT; m++) {
        const picked = chosen[m]!;
        const want = (d: keyof typeof DIFFICULTY_SHARE) => DIFFICULTY_SHARE[d] * (picked.length + 1) - picked.filter((i) => i.difficulty === d).length;
        const topicUse = (topic: string) => topicsIn[m]!.get(topic) ?? 0;
        let best = 0;
        for (let c = 1; c < left.length; c++) {
          const [a, b] = [left[c]!, left[best]!];
          const byDifficulty = want(a.difficulty) - want(b.difficulty);
          if (byDifficulty > 1e-9 || (Math.abs(byDifficulty) <= 1e-9 && topicUse(a.topic) < topicUse(b.topic))) best = c;
        }
        const [item] = left.splice(best, 1);
        if (item) {
          picked.push(item);
          topicsIn[m]!.set(item.topic, topicUse(item.topic) + 1);
        }
      }
    }
    chosen.forEach((picked, m) => {
      mocks[m]!.items[type] = picked.map((item) => item.id).toSorted();
    });
  }
  return { mocks };
}
