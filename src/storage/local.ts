import { EMPTY_PLAN, type StudyPlan } from '../analytics/plan.ts';

/** Small records kept in localStorage (IndexedDB holds attempts, runs and the notebook). */
const PLAN_KEY = 'pte-superior-trainer.plan';
const BACKUP_KEY = 'pte-superior-trainer.last-backup';

/** How often to remind her to export a backup (IndexedDB can be evicted). */
export const BACKUP_EVERY_DAYS = 7;

export function loadPlan(): StudyPlan {
  try {
    const saved = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as StudyPlan | null;
    return saved ? { ...EMPTY_PLAN, ...saved, results: { ...saved.results } } : EMPTY_PLAN;
  } catch {
    return EMPTY_PLAN;
  }
}

export function savePlan(plan: StudyPlan): void {
  localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
}

export function lastBackup(): string | null {
  return localStorage.getItem(BACKUP_KEY);
}

export function markBackedUp(at: string): void {
  localStorage.setItem(BACKUP_KEY, at);
}

/** True when there is no backup, or the last one is more than BACKUP_EVERY_DAYS old. */
export function backupDue(last: string | null, nowMs: number): boolean {
  return last === null || nowMs - Date.parse(last) > BACKUP_EVERY_DAYS * 86_400_000;
}
