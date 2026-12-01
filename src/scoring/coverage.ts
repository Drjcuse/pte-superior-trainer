import type { AppConfig } from '../config.ts';
import { contentStems, stems } from './tokens.ts';

/** A point a rater expects, with the words that show a response covered it. */
export interface ContentPoint {
  point: string;
  keywords: string[];
}

type CoverageConfig = Pick<AppConfig, 'heuristics'>;

/**
 * Heuristic: a keyword is present when all of its meaning-carrying words appear
 * (endings ignored); a point is covered when enough of its keywords are present.
 */
export function coversPoint(response: string, point: ContentPoint, config: CoverageConfig): boolean {
  const said = new Set(stems(response));
  const present = point.keywords.filter((keyword) => {
    const meaningful = contentStems(keyword);
    const needed = meaningful.length > 0 ? meaningful : stems(keyword);
    return needed.length > 0 && needed.every((word) => said.has(word));
  });
  return present.length > 0 && present.length / point.keywords.length >= config.heuristics.keywordCoverage;
}

export function coversAny(response: string, points: readonly ContentPoint[], config: CoverageConfig): boolean {
  return points.some((point) => coversPoint(response, point, config));
}
