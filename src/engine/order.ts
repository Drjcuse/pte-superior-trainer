/** What drill ordering needs to know about one past attempt. */
export interface PastAttempt {
  itemId: string;
  /** ISO timestamp. */
  at: string;
  score: number | null;
  max: number | null;
}

/** Share of marks on an attempt; an attempt that was never scored counts as 0. */
function share(attempt: PastAttempt): number {
  return attempt.score !== null && attempt.max ? attempt.score / attempt.max : 0;
}

/** Fisher–Yates, on a copy. */
export function randomOrder<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The order a drill serves items in: every item she has not tried yet first (in the order
 * `arrangeUnseen` gives, random in the app, id order in tests), then the ones she has tried,
 * weakest first by the share of marks on her latest attempt, and the longest ago first
 * among equals.
 */
export function drillOrder<T extends { id: string }>(
  items: readonly T[],
  attempts: readonly PastAttempt[],
  arrangeUnseen: (unseen: readonly T[]) => T[],
): T[] {
  const latest = new Map<string, PastAttempt>();
  for (const attempt of attempts) {
    const current = latest.get(attempt.itemId);
    if (!current || attempt.at > current.at) latest.set(attempt.itemId, attempt);
  }
  const unseen = items.filter((item) => !latest.has(item.id));
  const seen = items
    .filter((item) => latest.has(item.id))
    .toSorted((a, b) => {
      const [x, y] = [latest.get(a.id)!, latest.get(b.id)!];
      return share(x) - share(y) || x.at.localeCompare(y.at) || a.id.localeCompare(b.id);
    });
  return [...arrangeUnseen(unseen), ...seen];
}
