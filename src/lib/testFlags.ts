const KEY = 'pte-superior-trainer.test';

export type TestFlag = 'id-order' | 'all-items' | 'fake-asr';

function flags(): string[] {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',').map((flag) => flag.trim());
  } catch {
    return [];
  }
}

/**
 * Switches the end-to-end tests set in localStorage, never set in normal use:
 * "id-order" serves drill items in id order instead of shuffling unseen ones,
 * "all-items" lets a drill include the items reserved for mocks,
 * "fake-asr" replaces the speech recogniser with an instant, fixed transcript,
 * "clock=N" runs every timer and every prompt N times faster (see lib/clock.ts).
 */
export function testFlag(flag: TestFlag): boolean {
  return flags().includes(flag);
}

/** The time-compression factor from a "clock=N" flag; 1 in normal use. */
export function clockFactor(): number {
  const value = Number(flags().find((flag) => flag.startsWith('clock='))?.slice('clock='.length));
  return Number.isFinite(value) && value >= 1 ? value : 1;
}
