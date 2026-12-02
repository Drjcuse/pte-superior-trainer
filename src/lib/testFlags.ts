const KEY = 'pte-superior-trainer.test';

/**
 * Switches the end-to-end tests set in localStorage, never set in normal use:
 * "id-order" serves drill items in id order instead of shuffling unseen ones,
 * "all-items" lets a drill include the items reserved for mocks.
 */
export function testFlag(flag: 'id-order' | 'all-items'): boolean {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',').includes(flag);
  } catch {
    return false;
  }
}
