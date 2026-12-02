import type { AppConfig } from '../config.ts';
import { itemSpec } from '../spec/index.ts';
import { SKILLS, type ItemTypeId, type Skill } from '../spec/schema.ts';

export interface ItemResult {
  type: ItemTypeId;
  score: number;
  max: number;
}

/**
 * How a skill's items are combined:
 * - item-mean (default): each item becomes the fraction of its own maximum, and the skill is
 *   the plain mean over its items, so every question weighs the same whatever its raw maximum.
 * - raw-points: raw points earned over raw points available, pooled; long items (a Read Aloud
 *   is worth a point per word) dominate. Kept for comparison.
 */
export type SkillPooling = 'item-mean' | 'raw-points';

export interface Estimate {
  /** Raw points earned and available across the pooled items (shown for reference). */
  score: number;
  max: number;
  /** Items counted. */
  items: number;
  /** The pooled share (0-1) under the chosen pooling, before scaling. */
  share: number;
  /** Heuristic position on the reporting scale. Not a PTE score. */
  scaled: number;
}

export type SkillEstimates = Record<Skill | 'overall', Estimate | null>;

type ScaleConfig = Pick<AppConfig, 'scale' | 'calibrationOffset' | 'skillPooling'>;

/** What one item type adds to a skill: its weight in the skill and what it earned of that weight (both 0-1). */
export interface Contribution {
  type: ItemTypeId;
  items: number;
  weight: number;
  earned: number;
}

function counted(results: readonly ItemResult[]): ItemResult[] {
  return results.filter((r) => r.max > 0);
}

/** Splits a pool's share by item type. The `earned` values add up to the pool's share. */
function contributions(results: readonly ItemResult[], pooling: SkillPooling): Contribution[] {
  const pool = counted(results);
  const totalMax = pool.reduce((sum, r) => sum + r.max, 0);
  const byType = new Map<ItemTypeId, Contribution>();
  for (const r of pool) {
    const row = byType.get(r.type) ?? { type: r.type, items: 0, weight: 0, earned: 0 };
    row.items += 1;
    if (pooling === 'item-mean') {
      row.weight += 1 / pool.length;
      row.earned += r.score / r.max / pool.length;
    } else {
      row.weight += r.max / totalMax;
      row.earned += r.score / totalMax;
    }
    byType.set(r.type, row);
  }
  return [...byType.values()];
}

function estimate(results: readonly ItemResult[], offset: number, config: ScaleConfig): Estimate | null {
  const pool = counted(results);
  if (pool.length === 0) return null;
  const share = contributions(pool, config.skillPooling).reduce((sum, c) => sum + c.earned, 0);
  const { min: low, max: high } = config.scale;
  const scaled = Math.round(low + share * (high - low) + offset);
  return {
    score: pool.reduce((sum, r) => sum + r.score, 0),
    max: pool.reduce((sum, r) => sum + r.max, 0),
    items: pool.length,
    share,
    scaled: Math.min(high, Math.max(low, scaled)),
  };
}

const inSkill = (skill: Skill) => (r: ItemResult) => itemSpec(r.type).skills.includes(skill);

/**
 * Heuristic skill estimates: each item counts once towards every skill it maps to, the items
 * are pooled (see SkillPooling), the share is mapped linearly onto the reporting scale, and
 * the per-skill calibration offset is added. Pearson's real scaling is unpublished.
 */
export function estimateSkills(results: readonly ItemResult[], config: ScaleConfig): SkillEstimates {
  const scored = results.filter((r) => itemSpec(r.type).skills.length > 0);
  return {
    ...(Object.fromEntries(
      SKILLS.map((skill) => [skill, estimate(scored.filter(inSkill(skill)), config.calibrationOffset[skill], config)]),
    ) as Record<Skill, Estimate | null>),
    overall: estimate(scored, 0, config),
  };
}

/** Per skill, how much each item type contributed to the estimate, largest weight first. */
export function skillContributions(results: readonly ItemResult[], pooling: SkillPooling): Record<Skill, Contribution[]> {
  return Object.fromEntries(
    SKILLS.map((skill) => [skill, contributions(results.filter(inSkill(skill)), pooling).toSorted((a, b) => b.weight - a.weight || a.type.localeCompare(b.type))]),
  ) as Record<Skill, Contribution[]>;
}
