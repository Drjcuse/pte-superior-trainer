import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PronunciationSample, Score } from '../scoring/index.ts';
import type { ItemTypeId, TraitId } from '../spec/schema.ts';

/** One finished attempt at one item. */
export interface Attempt {
  id?: number;
  itemId: string;
  type: ItemTypeId;
  mode: 'drill';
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
  attempts: { key: number; value: Attempt; indexes: { type: ItemTypeId } };
  recordings: { key: number; value: StoredRecording };
  reports: { key: number; value: ItemReport };
}

let db: Promise<IDBPDatabase<Schema>> | null = null;

function open(): Promise<IDBPDatabase<Schema>> {
  db ??= openDB<Schema>('pte-superior-trainer', 2, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true }).createIndex('type', 'type');
        database.createObjectStore('recordings', { keyPath: 'attemptId' });
      }
      if (oldVersion < 2) database.createObjectStore('reports', { keyPath: 'id', autoIncrement: true });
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
  version: 1;
  exportedAt: string;
  settings: unknown;
  attempts: Attempt[];
  reports: ItemReport[];
}

export async function exportData(settings: unknown): Promise<ExportFile> {
  const database = await open();
  return {
    app: 'pte-superior-trainer',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    attempts: await database.getAll('attempts'),
    reports: await database.getAll('reports'),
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
