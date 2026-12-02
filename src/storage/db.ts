import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MockRun } from '../engine/mock.ts';
import type { Pause, PronunciationSample, Score } from '../scoring/index.ts';
import type { ItemTypeId, TraitId } from '../spec/schema.ts';
import type { NotebookEntry } from '../analytics/notebook.ts';

/** One finished attempt at one item. */
export interface Attempt {
  id?: number;
  itemId: string;
  type: ItemTypeId;
  mode: 'drill' | 'mock';
  /** Mock attempts: the run and the question number (0-based) they belong to. */
  runId?: number;
  position?: number;
  /** ISO timestamp. */
  at: string;
  /** The answer as given: text, selected indexes, and so on. */
  response: unknown;
  /** Null until the attempt has been scored (speech is scored once transcribed). */
  score: number | null;
  max: number | null;
  /** Per-trait scores, when the item has traits (attempts saved before this field have none). */
  traits?: Partial<Record<TraitId, Score>>;
  hasRecording: boolean;
  /** What the speech recogniser heard. */
  transcript?: string;
  recordingMs?: number;
  stopReason?: string;
  /** Silences measured while recording, kept so a mock answer can be scored after the test. */
  pauses?: Pause[];
  /** Why a spoken mock answer has no score (the recogniser failed), when it has none. */
  unscoredReason?: string;
  /** Mock only: why the item has no answer (time ran out, a reload cut a recording off, or Next before recording). */
  unanswered?: 'time' | 'interrupted' | 'skipped';
}

/** Reasons she can give when reporting an item. */
export const REPORT_REASONS = [
  'Wrong answer key',
  'More than one right answer',
  'Typo or error in the text',
  'Audio problem',
  'Image or chart problem',
  'Other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** A problem she reported with a content item. */
export interface ItemReport {
  id?: number;
  itemId: string;
  type: ItemTypeId;
  reason: ReportReason;
  note: string;
  /** ISO timestamp. */
  at: string;
}

export interface StoredRecording {
  attemptId: number;
  blob: Blob;
  mimeType: string;
}

interface Schema extends DBSchema {
  attempts: { key: number; value: Attempt; indexes: { type: ItemTypeId; runId: number } };
  recordings: { key: number; value: StoredRecording };
  reports: { key: number; value: ItemReport };
  mockRuns: { key: number; value: MockRun };
  notebook: { key: string; value: NotebookEntry };
}

let db: Promise<IDBPDatabase<Schema>> | null = null;

function open(): Promise<IDBPDatabase<Schema>> {
  db ??= openDB<Schema>('pte-superior-trainer', 3, {
    upgrade(database, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        database.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true }).createIndex('type', 'type');
        database.createObjectStore('recordings', { keyPath: 'attemptId' });
      }
      if (oldVersion < 2) database.createObjectStore('reports', { keyPath: 'id', autoIncrement: true });
      if (oldVersion < 3) {
        transaction.objectStore('attempts').createIndex('runId', 'runId');
        database.createObjectStore('mockRuns', { keyPath: 'id', autoIncrement: true });
        database.createObjectStore('notebook', { keyPath: 'key' });
      }
    },
  });
  return db;
}

/** Saves an attempt and, for spoken responses, its audio. Returns the attempt id. */
export async function saveAttempt(attempt: Attempt, recording?: { blob: Blob; mimeType: string }): Promise<number> {
  const database = await open();
  const tx = database.transaction(['attempts', 'recordings'], 'readwrite');
  const id = await tx.objectStore('attempts').add(attempt);
  if (recording) await tx.objectStore('recordings').put({ attemptId: id, ...recording });
  await tx.done;
  return id;
}

/** Newest first. */
export async function listAttempts(): Promise<Attempt[]> {
  return (await (await open()).getAll('attempts')).toReversed();
}

/** Every attempt at one item type, in the order saved. */
export async function attemptsOfType(type: ItemTypeId): Promise<Attempt[]> {
  return (await open()).getAllFromIndex('attempts', 'type', type);
}

export async function saveReport(report: ItemReport): Promise<number> {
  return (await open()).add('reports', report);
}

/** Newest first. */
export async function listReports(): Promise<ItemReport[]> {
  return (await (await open()).getAll('reports')).toReversed();
}

/** Everything she has saved, as one JSON-ready object. Recordings stay on the device. */
export interface ExportFile {
  app: 'pte-superior-trainer';
  version: 2;
  exportedAt: string;
  settings: unknown;
  plan: unknown;
  attempts: Attempt[];
  reports: ItemReport[];
  mockRuns: MockRun[];
  notebook: NotebookEntry[];
}

export async function exportData(settings: unknown, plan: unknown): Promise<ExportFile> {
  const database = await open();
  return {
    app: 'pte-superior-trainer',
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    plan,
    attempts: await database.getAll('attempts'),
    reports: await database.getAll('reports'),
    mockRuns: await database.getAll('mockRuns'),
    notebook: await database.getAll('notebook'),
  };
}

export async function getRecording(attemptId: number): Promise<StoredRecording | undefined> {
  return (await open()).get('recordings', attemptId);
}

/** Adds the score (and transcript) once a spoken answer has been transcribed. */
export async function updateAttempt(id: number, change: Partial<Attempt>): Promise<void> {
  const database = await open();
  const tx = database.transaction('attempts', 'readwrite');
  const current = await tx.store.get(id);
  if (current) await tx.store.put({ ...current, ...change });
  await tx.done;
}

/** Pronunciation estimates from every scored Read Aloud and Repeat Sentence attempt. */
export async function pronunciationHistory(): Promise<PronunciationSample[]> {
  const attempts = await (await open()).getAll('attempts');
  return attempts.flatMap((attempt) => {
    const pronunciation = attempt.traits?.pronunciation;
    const measured = attempt.type === 'read-aloud' || attempt.type === 'repeat-sentence';
    return measured && pronunciation ? [{ at: attempt.at, score: pronunciation.score }] : [];
  });
}

// ---------- mock runs ----------

export async function createMockRun(run: MockRun): Promise<number> {
  return (await open()).add('mockRuns', run);
}

export async function getMockRun(id: number): Promise<MockRun | undefined> {
  return (await open()).get('mockRuns', id);
}

/** Newest first. */
export async function listMockRuns(): Promise<MockRun[]> {
  return (await (await open()).getAll('mockRuns')).toReversed();
}

/** Saves run state that answers nothing: entering an item, its draft, a deadline. */
export async function putMockRun(run: MockRun): Promise<void> {
  await (await open()).put('mockRuns', run);
}

/**
 * Saves the answers to one or more mock items and the run's new position in a single
 * transaction, so a crash can never leave an answer saved with the item still open
 * (which would let it be answered twice). Returns the new attempt ids, in order.
 */
export async function commitMockAnswers(
  run: MockRun,
  answers: readonly { attempt: Attempt; recording?: { blob: Blob; mimeType: string } }[],
): Promise<number[]> {
  const database = await open();
  const tx = database.transaction(['attempts', 'recordings', 'mockRuns'], 'readwrite');
  const ids: number[] = [];
  for (const { attempt, recording } of answers) {
    const id = await tx.objectStore('attempts').add(attempt);
    if (recording) await tx.objectStore('recordings').put({ attemptId: id, ...recording });
    ids.push(id);
  }
  await tx.objectStore('mockRuns').put(run);
  await tx.done;
  return ids;
}

/** Every attempt saved in one mock run, in question order. */
export async function attemptsOfRun(runId: number): Promise<Attempt[]> {
  const attempts = await (await open()).getAllFromIndex('attempts', 'runId', runId);
  return attempts.toSorted((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

export async function getAttempt(id: number): Promise<Attempt | undefined> {
  return (await open()).get('attempts', id);
}

export async function allAttempts(): Promise<Attempt[]> {
  return (await open()).getAll('attempts');
}

// ---------- mistake notebook ----------

export async function listNotebook(): Promise<NotebookEntry[]> {
  return (await open()).getAll('notebook');
}

export async function getNotebookEntries(keys: readonly string[]): Promise<(NotebookEntry | undefined)[]> {
  const database = await open();
  return Promise.all(keys.map((key) => database.get('notebook', key)));
}

export async function putNotebookEntries(entries: readonly NotebookEntry[]): Promise<void> {
  const tx = (await open()).transaction('notebook', 'readwrite');
  for (const entry of entries) await tx.store.put(entry);
  await tx.done;
}

// ---------- import ----------

export interface ImportWrite {
  /** Runs to add, each with the id it had in the file (to remap its attempts). */
  runs: { fileId: number | undefined; run: MockRun }[];
  /** Run ids from the file that already exist here, mapped to the local id. */
  existingRunIds: Map<number, number>;
  attempts: Attempt[];
  reports: ItemReport[];
  notebook: NotebookEntry[];
}

/** Writes a merged import in one transaction, giving imported mock attempts their new run ids. */
export async function writeImport(write: ImportWrite): Promise<void> {
  const database = await open();
  const tx = database.transaction(['attempts', 'reports', 'mockRuns', 'notebook'], 'readwrite');
  const runIds = new Map(write.existingRunIds);
  for (const { fileId, run } of write.runs) {
    const id = await tx.objectStore('mockRuns').add(run);
    if (fileId !== undefined) runIds.set(fileId, id);
  }
  for (const attempt of write.attempts) {
    const { runId: fileRunId, ...rest } = attempt;
    const runId = fileRunId === undefined ? undefined : runIds.get(fileRunId);
    await tx.objectStore('attempts').add(runId === undefined ? rest : { ...rest, runId });
  }
  for (const report of write.reports) await tx.objectStore('reports').add(report);
  for (const entry of write.notebook) await tx.objectStore('notebook').put(entry);
  await tx.done;
}

/** Clears the recorded failure on spoken attempts, so they are transcribed again. */
export async function clearUnscoredReasons(ids: readonly number[]): Promise<void> {
  const tx = (await open()).transaction('attempts', 'readwrite');
  for (const id of ids) {
    const current = await tx.store.get(id);
    if (current) {
      const { unscoredReason: _reason, ...rest } = current;
      await tx.store.put(rest);
    }
  }
  await tx.done;
}
