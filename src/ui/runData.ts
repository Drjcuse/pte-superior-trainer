import { officialResults } from '../analytics/plan.ts';
import { calibration, skillEstimates, type Offsets, type RunEstimate, NO_OFFSET, type CalibrationPair } from '../analytics/stats.ts';
import type { AppConfig } from '../config.ts';
import { loadPlan } from '../storage/local.ts';
import { attemptsOfRun, listMockRuns } from '../storage/db.ts';

/** Uncalibrated estimates of every finished mock, oldest first. */
export async function finishedRunEstimates(config: Pick<AppConfig, 'scale' | 'skillPooling'>): Promise<RunEstimate[]> {
  const runs = (await listMockRuns()).filter((run) => run.status === 'finished' && run.id !== undefined);
  const estimates = await Promise.all(
    runs.map(async (run) => ({
      runId: run.id!,
      mockId: run.mockId,
      at: run.finishedAt ?? run.startedAt,
      estimates: skillEstimates(await attemptsOfRun(run.id!), config),
    })),
  );
  return estimates.toSorted((a, b) => a.at.localeCompare(b.at));
}

export interface CalibrationState {
  /** The offsets worked out from official results (whether or not they are applied). */
  computed: Offsets;
  pairs: CalibrationPair[];
  /** What to add to estimates now: the computed offsets when calibration is on, else zero. */
  applied: Offsets;
}

export async function loadCalibration(config: Pick<AppConfig, 'scale' | 'skillPooling' | 'applyCalibration'>): Promise<CalibrationState> {
  const { offsets, pairs } = calibration(officialResults(loadPlan()), await finishedRunEstimates(config));
  return { computed: offsets, pairs, applied: config.applyCalibration ? offsets : NO_OFFSET };
}
