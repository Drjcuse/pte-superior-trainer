import { clockFactor } from './testFlags.ts';

const ANCHOR_KEY = 'pte-superior-trainer.test-clock-anchor';

const factor = clockFactor();

/**
 * Under test compression the clock runs `factor` times faster from a fixed epoch anchor.
 * The anchor is kept in localStorage so the compressed clock carries on across a reload
 * instead of jumping.
 */
function anchor(): number {
  if (factor === 1) return 0;
  const saved = Number(localStorage.getItem(ANCHOR_KEY));
  if (Number.isFinite(saved) && saved > 0) return saved;
  const start = Date.now();
  localStorage.setItem(ANCHOR_KEY, String(start));
  return start;
}

const anchorMs = anchor();

/**
 * Milliseconds since the epoch: the app's one clock. Every countdown, recording limit,
 * silence rule and saved mock deadline reads it, so a deadline saved before a reload
 * is still right after it.
 */
export function now(): number {
  return factor === 1 ? Date.now() : anchorMs + (Date.now() - anchorMs) * factor;
}

/** How many times faster than real time the clock runs (1 except in tests). */
export const timeFactor = factor;
