import type { AppConfig } from '../config.ts';
import { itemSpec } from '../spec/index.ts';
import { SKILLS, type ItemTypeId, type Skill } from '../spec/schema.ts';

export interface ItemResult {
  type: ItemTypeId;
  score: number;
  max: number;
}

export interface Estimate {
  /** Raw points earned and available across the pooled items. */
  score: number;
  max: number;
  /** Heuristic position on the reporting scale. Not a PTE score. */
  scaled: number;
}

export type SkillEstimates = Record<Skill | 'overall', Estimate | null>;

type ScaleConfig = Pick<AppConfig, 'scale' | 'calibrationOffset'>;

function estimate(results: readonly ItemResult[], offset: number, config: ScaleConfig): Estimate | null {
  const score = results.reduce((total, r) => total + r.score, 0);
  const max = results.reduce((total, r) => total + r.max, 0);
  if (max === 0) return null;
  const { min: low, max: high } = config.scale;
  const scaled = Math.round(low + (score / max) * (high - low) + offset);
  return { score, max, scaled: Math.min(high, Math.max(low, scaled)) };
}

/**
 * Heuristic skill estimates: each item's raw points count towards every skill it
 * maps to, the pooled percentage is mapped linearly onto the reporting scale, and
 * the per-skill calibration offset is added. Pearson's real scaling is unpublished.
 */
export function estimateSkills(results: readonly ItemResult[], config: ScaleConfig): SkillEstimates {
  const bySkill = (skill: Skill) => results.filter((r) => itemSpec(r.type).skills.includes(skill));
  const scored = results.filter((r) => itemSpec(r.type).skills.length > 0);
  return {
    ...(Object.fromEntries(
      SKILLS.map((skill) => [skill, estimate(bySkill(skill), config.calibrationOffset[skill], config)]),
    ) as Record<Skill, Estimate | null>),
    overall: estimate(scored, 0, config),
  };
}
