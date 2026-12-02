import { z } from 'zod';
import type { NotebookEntry } from '../analytics/notebook.ts';
import type { StudyPlan } from '../analytics/plan.ts';
import type { MockRun } from '../engine/mock.ts';
import { itemTypeIdSchema, partIdSchema, SKILLS } from '../spec/schema.ts';
import type { Attempt, ImportWrite, ItemReport } from './db.ts';
import { REPORT_REASONS } from './db.ts';

/**
 * Reading a backup file back in: check it against the export format (version 1 or 2),
 * then merge it with what is already on the device without making duplicates.
 */

const isoTime = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'not a date');
const points = z.object({ score: z.number(), max: z.number() });

const attemptSchema = z.looseObject({
  id: z.number().optional(),
  itemId: z.string().min(1),
  type: itemTypeIdSchema,
  mode: z.enum(['drill', 'mock']),
  at: isoTime,
  response: z.unknown(),
  score: z.number().nullable(),
  max: z.number().nullable(),
  traits: z.record(z.string(), points).optional(),
  hasRecording: z.boolean(),
  runId: z.number().optional(),
  position: z.number().optional(),
});

const reportSchema = z.looseObject({
  id: z.number().optional(),
  itemId: z.string().min(1),
  type: itemTypeIdSchema,
  reason: z.enum(REPORT_REASONS),
  note: z.string(),
  at: isoTime,
});

const runSchema = z.looseObject({
  id: z.number().optional(),
  mockId: z.string().min(1),
  startedAt: isoTime,
  finishedAt: isoTime.optional(),
  status: z.enum(['in-progress', 'finished', 'abandoned']),
  slots: z.array(z.object({ type: itemTypeIdSchema, itemId: z.string(), part: partIdSchema })),
  position: z.number().int().min(0),
  entered: z.boolean(),
  deadlines: z.record(z.string(), z.number()),
});

const notebookSchema = z.looseObject({
  key: z.string().min(1),
  itemId: z.string(),
  type: z.enum(['write-from-dictation', 'fib-listening']),
  heard: z.string(),
  typed: z.string().nullable(),
  context: z.string(),
  box: z.number().int().min(1).max(6),
  due: z.string(),
  updatedAt: isoTime,
  misses: z.number(),
  reviews: z.number(),
});

const skillScores = z.object(Object.fromEntries(SKILLS.map((skill) => [skill, z.number().int().min(10).max(90)])) as Record<(typeof SKILLS)[number], z.ZodNumber>);
const officialSchema = z.object({ date: z.string(), scores: skillScores });
const planSchema = z.object({
  startDate: z.string().nullable(),
  testDate: z.string().nullable(),
  results: z.object({ start: officialSchema.optional(), midpoint: officialSchema.optional(), 'final-week': officialSchema.optional() }),
});

const exportSchema = z.discriminatedUnion('version', [
  z.object({ app: z.literal('pte-superior-trainer'), version: z.literal(1), exportedAt: isoTime, settings: z.unknown(), attempts: z.array(attemptSchema), reports: z.array(reportSchema) }),
  z.object({
    app: z.literal('pte-superior-trainer'),
    version: z.literal(2),
    exportedAt: isoTime,
    settings: z.unknown(),
    plan: planSchema.nullable().optional(),
    attempts: z.array(attemptSchema),
    reports: z.array(reportSchema),
    mockRuns: z.array(runSchema),
    notebook: z.array(notebookSchema),
  }),
]);

export interface ParsedImport {
  version: 1 | 2;
  settings: unknown;
  plan: StudyPlan | null;
  attempts: Attempt[];
  reports: ItemReport[];
  mockRuns: MockRun[];
  notebook: NotebookEntry[];
}

/** Checks a file's JSON against the export format. Throws an Error listing what is wrong. */
export function parseImport(json: unknown): ParsedImport {
  const result = exportSchema.safeParse(json);
  if (!result.success) {
    const problems = result.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.') || '(file)'}: ${issue.message}`);
    throw new Error(`This is not a PTE Superior Trainer backup. ${problems.join('; ')}`);
  }
  const data = result.data;
  return {
    version: data.version,
    settings: data.settings,
    plan: data.version === 2 ? ((data.plan ?? null) as StudyPlan | null) : null,
    attempts: data.attempts as Attempt[],
    reports: data.reports as ItemReport[],
    mockRuns: data.version === 2 ? (data.mockRuns as MockRun[]) : [],
    notebook: data.version === 2 ? (data.notebook as NotebookEntry[]) : [],
  };
}

const attemptKey = (a: Pick<Attempt, 'itemId' | 'at' | 'mode'>) => `${a.mode}|${a.itemId}|${a.at}`;
const reportKey = (r: Pick<ItemReport, 'itemId' | 'at'>) => `${r.itemId}|${r.at}`;
const runKey = (r: Pick<MockRun, 'mockId' | 'startedAt'>) => `${r.mockId}|${r.startedAt}`;

export interface Existing {
  attempts: readonly Attempt[];
  reports: readonly ItemReport[];
  mockRuns: readonly MockRun[];
  notebook: readonly NotebookEntry[];
}

export interface MergeSummary {
  attempts: number;
  reports: number;
  mockRuns: number;
  notebook: number;
  skipped: number;
}

/**
 * What an import adds. A record already here (same item and time; same mock and start
 * time; same notebook word) is skipped, except a notebook word changed more recently in
 * the file. Imported answers come without their audio, and a mock still running in the
 * file comes in as abandoned (only one mock runs at a time, on this device).
 */
export function planImport(existing: Existing, incoming: ParsedImport): { write: ImportWrite; summary: MergeSummary } {
  const haveAttempts = new Set(existing.attempts.map(attemptKey));
  const haveReports = new Set(existing.reports.map(reportKey));
  const haveRuns = new Map(existing.mockRuns.map((run) => [runKey(run), run.id!]));
  const haveNotes = new Map(existing.notebook.map((entry) => [entry.key, entry]));
  let skipped = 0;

  const existingRunIds = new Map<number, number>();
  const runs: ImportWrite['runs'] = [];
  for (const run of incoming.mockRuns) {
    const local = haveRuns.get(runKey(run));
    if (local !== undefined) {
      if (run.id !== undefined) existingRunIds.set(run.id, local);
      skipped++;
      continue;
    }
    haveRuns.set(runKey(run), -1);
    const { id, ...rest } = run;
    runs.push({ fileId: id, run: rest.status === 'in-progress' ? { ...rest, status: 'abandoned' } : rest });
  }

  const attempts: Attempt[] = [];
  for (const attempt of incoming.attempts) {
    if (haveAttempts.has(attemptKey(attempt))) {
      skipped++;
      continue;
    }
    haveAttempts.add(attemptKey(attempt));
    const { id: _id, ...rest } = attempt;
    attempts.push({ ...rest, hasRecording: false });
  }

  const reports: ItemReport[] = [];
  for (const report of incoming.reports) {
    if (haveReports.has(reportKey(report))) {
      skipped++;
      continue;
    }
    haveReports.add(reportKey(report));
    const { id: _id, ...rest } = report;
    reports.push(rest);
  }

  const notebook: NotebookEntry[] = [];
  for (const entry of incoming.notebook) {
    const local = haveNotes.get(entry.key);
    if (local && local.updatedAt >= entry.updatedAt) {
      skipped++;
      continue;
    }
    haveNotes.set(entry.key, entry);
    notebook.push(entry);
  }

  return {
    write: { runs, existingRunIds, attempts, reports, notebook },
    summary: { attempts: attempts.length, reports: reports.length, mockRuns: runs.length, notebook: notebook.length, skipped },
  };
}

/** Plan merge: dates already set here win; official results fill in checkpoints still empty here. */
export function mergePlan(local: StudyPlan, incoming: StudyPlan | null): StudyPlan {
  if (!incoming) return local;
  return {
    startDate: local.startDate ?? incoming.startDate,
    testDate: local.testDate ?? incoming.testDate,
    results: { ...incoming.results, ...local.results },
  };
}
