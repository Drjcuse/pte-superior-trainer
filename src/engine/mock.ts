import type { MockSet } from '../content/pools.ts';
import { itemSpec, testSpec } from '../spec/index.ts';
import type { ItemTypeId, PartId } from '../spec/schema.ts';

/**
 * A full mock exam: which items, in what order, and the state of a run through them.
 * Everything here is pure, so the rules (no going back, no second answer, timers that
 * survive a reload) are unit-tested without a browser.
 */

/** Scored questions in every mock: inside the real test's 65–75, plus Personal Introduction. */
export const SCORED_ITEMS_PER_MOCK = 70;

/** The Personal Introduction is unscored and has no content bank: one fixed prompt. */
export const PERSONAL_INTRODUCTION_ID = 'personal-introduction';

export interface MockSlot {
  type: ItemTypeId;
  itemId: string;
  part: PartId;
}

/** Item types in test order (the spec lists them in the order the test runs them). */
const TEST_ORDER: ItemTypeId[] = testSpec.items.map((item) => item.id);

/**
 * The questions of one mock, in test order. Each type starts at its spec minimum; the
 * remaining questions (to reach SCORED_ITEMS_PER_MOCK) go one each to types that have room,
 * rotating with the mock number so the five mocks differ. Items come from the mock's own
 * reserved set in id order, so a mock always has the same questions.
 */
export function composeMock(set: MockSet, mockIndex: number): MockSlot[] {
  const counts = new Map<ItemTypeId, number>();
  for (const type of TEST_ORDER) {
    if (type === 'personal-introduction') continue;
    counts.set(type, itemSpec(type).countPerMock.min);
  }
  const roomy = TEST_ORDER.filter((type) => {
    const available = type === 'personal-introduction' ? 0 : (set.items[type]?.length ?? 0);
    return type !== 'personal-introduction' && Math.min(itemSpec(type).countPerMock.max, available) > itemSpec(type).countPerMock.min;
  });
  let total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  for (let k = 0; total < SCORED_ITEMS_PER_MOCK && k < roomy.length; k++) {
    const type = roomy[(mockIndex * 5 + k) % roomy.length]!;
    counts.set(type, counts.get(type)! + 1);
    total++;
  }

  const slots: MockSlot[] = [];
  for (const type of TEST_ORDER) {
    const { part } = itemSpec(type);
    if (type === 'personal-introduction') {
      slots.push({ type, itemId: PERSONAL_INTRODUCTION_ID, part });
      continue;
    }
    const ids = (set.items[type] ?? []).toSorted().slice(0, counts.get(type));
    if (ids.length < itemSpec(type).countPerMock.min) throw new Error(`${set.id}: only ${ids.length} ${type} items reserved`);
    for (const itemId of ids) slots.push({ type, itemId, part });
  }
  return slots;
}

/** Scored questions in a mock (everything but the Personal Introduction). */
export function scoredCount(slots: readonly MockSlot[]): number {
  return slots.filter((slot) => itemSpec(slot.type).skills.length > 0).length;
}

/** Item types that run on their own clock rather than the section's shared one. */
function hasOwnTimer(type: ItemTypeId): boolean {
  return itemSpec(type).response.kind === 'item-timer';
}

/**
 * Minutes on a part's shared timer. Pearson gives each part a range, not a figure; a
 * mock gets the point in that range matching how many questions it has, out of the
 * fewest and most the spec allows. Items with their own timer (Summarize Spoken Text's
 * 10 minutes) are taken out of the shared time.
 */
export function sharedMinutes(slots: readonly MockSlot[], part: PartId): number {
  const spec = testSpec.parts.find((p) => p.id === part)!;
  const types = testSpec.items.filter((item) => item.part === part);
  const fewest = types.reduce((sum, item) => sum + item.countPerMock.min, 0);
  const most = types.reduce((sum, item) => sum + item.countPerMock.max, 0);
  const here = slots.filter((slot) => slot.part === part).length;
  const share = most === fewest ? 1 : Math.min(1, Math.max(0, (here - fewest) / (most - fewest)));
  const minutes = spec.minutes.min + (spec.minutes.max - spec.minutes.min) * share;
  const ownTimers = slots
    .filter((slot) => slot.part === part && hasOwnTimer(slot.type))
    .reduce((sum, slot) => {
      const response = itemSpec(slot.type).response;
      return sum + (response.kind === 'item-timer' ? response.seconds / 60 : 0);
    }, 0);
  return Math.round(minutes - ownTimers);
}

/** Does this question count down on its part's shared timer? */
export function onSharedTimer(slot: MockSlot): boolean {
  const part = testSpec.parts.find((p) => p.id === slot.part)!;
  return part.timer === 'shared' && !hasOwnTimer(slot.type);
}

/** A recorded item cannot be resumed: once it has started, leaving it forfeits it. */
export function isRecorded(type: ItemTypeId): boolean {
  return itemSpec(type).response.kind === 'record';
}

export interface MockRun {
  id?: number;
  mockId: string;
  /** ISO timestamps. */
  startedAt: string;
  finishedAt?: string;
  status: 'in-progress' | 'finished' | 'abandoned';
  slots: MockSlot[];
  /** The question on screen (0-based). Only ever increases. */
  position: number;
  /** The question at `position` has been shown, so its prompt has started. */
  entered: boolean;
  /** Epoch ms (from lib/clock) when time runs out, once each timer has started. */
  deadlines: Partial<Record<PartId, number>> & { item?: number };
  /** The answer so far to the question on screen (objective and typed items). */
  draft?: unknown;
}

export function newRun(mockId: string, slots: MockSlot[], startedAt: string): MockRun {
  return { mockId, startedAt, status: 'in-progress', slots, position: 0, entered: false, deadlines: {} };
}

export function currentSlot(run: MockRun): MockSlot | null {
  return run.status === 'in-progress' ? (run.slots[run.position] ?? null) : null;
}

/** Marks the current question as shown and starts any timer it begins. */
export function enter(run: MockRun, nowMs: number): MockRun {
  const slot = currentSlot(run);
  if (!slot || run.entered) return run;
  const deadlines = { ...run.deadlines };
  if (onSharedTimer(slot) && deadlines[slot.part] === undefined) {
    deadlines[slot.part] = nowMs + sharedMinutes(run.slots, slot.part) * 60_000;
  }
  const response = itemSpec(slot.type).response;
  if (response.kind === 'item-timer') deadlines.item = nowMs + response.seconds * 1000;
  return { ...run, entered: true, deadlines };
}

/** When the question on screen runs out of time (epoch ms), or null if nothing times it. */
export function deadlineOf(run: MockRun): number | null {
  const slot = currentSlot(run);
  if (!slot || !run.entered) return null;
  if (onSharedTimer(slot)) return run.deadlines[slot.part] ?? null;
  return hasOwnTimer(slot.type) ? (run.deadlines.item ?? null) : null;
}

/**
 * The positions to close when the question on screen is answered: just this one, or,
 * when the shared section timer has run out, this one and every question left in the
 * section (they score 0, with their maximum still counted).
 */
export function positionsToClose(run: MockRun, nowMs: number): number[] {
  const slot = currentSlot(run);
  if (!slot) return [];
  const deadline = deadlineOf(run);
  if (!onSharedTimer(slot) || deadline === null || nowMs < deadline) return [run.position];
  const closing: number[] = [];
  for (let p = run.position; p < run.slots.length && run.slots[p]!.part === slot.part && onSharedTimer(run.slots[p]!); p++) closing.push(p);
  return closing;
}

/** Moves past the given positions. A run never moves backwards. */
export function advance(run: MockRun, closed: readonly number[], finishedAt: string): MockRun {
  const last = Math.max(run.position, ...closed);
  const position = last + 1;
  const { item: _item, ...sectionDeadlines } = run.deadlines;
  const next: MockRun = { ...run, position, entered: false, draft: undefined, deadlines: sectionDeadlines };
  return position >= run.slots.length ? { ...next, status: 'finished', finishedAt } : next;
}

export type ResumeAction =
  /** Carry on with the question on screen, with its draft. */
  | 'continue'
  /** It was a recording that a reload cut off: record it as unanswered and move on. */
  | 'forfeit';

/** What to do with the question on screen when a run is reopened (after a reload or crash). */
export function resumeAction(run: MockRun): ResumeAction {
  const slot = currentSlot(run);
  return slot && run.entered && isRecorded(slot.type) ? 'forfeit' : 'continue';
}

/**
 * Part 1 recordings are transcribed only once Part 2 begins, so the recogniser does not
 * compete with the microphone while she is still speaking.
 */
export function mayTranscribe(run: MockRun): boolean {
  const slot = currentSlot(run);
  return !slot || slot.part !== 'speaking-writing';
}
