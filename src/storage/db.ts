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

export interface StoredRecording {
  attemptId: number;
  blob: Blob;
  mimeType: string;
}

interface Schema extends DBSchema {
  attempts: { key: number; value: Attempt; indexes: { type: ItemTypeId } };
  recordings: { key: number; value: StoredRecording };
}

let db: Promise<IDBPDatabase<Schema>> | null = null;

function open(): Promise<IDBPDatabase<Schema>> {
  db ??= openDB<Schema>('pte-superior-trainer', 1, {
    upgrade(database) {
      database.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true }).createIndex('type', 'type');
      database.createObjectStore('recordings', { keyPath: 'attemptId' });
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
