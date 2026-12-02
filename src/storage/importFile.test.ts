import { describe, expect, it } from 'vitest';
import type { MockRun } from '../engine/mock.ts';
import type { Attempt } from './db.ts';
import { mergePlan, parseImport, planImport } from './importFile.ts';

const attempt = (over: Partial<Attempt> = {}): Attempt => ({
  itemId: 'mcs-r-001',
  type: 'mc-single-reading',
  mode: 'drill',
  at: '2026-12-01T10:00:00.000Z',
  response: { kind: 'choices', selected: [1] },
  score: 1,
  max: 1,
  hasRecording: false,
  ...over,
});
const run = (over: { [K in keyof MockRun]?: MockRun[K] | undefined } = {}): MockRun => ({
  id: 7,
  mockId: 'mock-1',
  startedAt: '2026-12-01T09:00:00.000Z',
  status: 'finished',
  slots: [{ type: 'mc-single-reading', itemId: 'mcs-r-002', part: 'reading' }],
  position: 1,
  entered: false,
  deadlines: { reading: 123 },
  ...over,
}) as MockRun;
const file = (over: object = {}) => ({
  app: 'pte-superior-trainer',
  version: 2,
  exportedAt: '2026-12-02T00:00:00.000Z',
  settings: {},
  plan: null,
  attempts: [],
  reports: [],
  mockRuns: [],
  notebook: [],
  ...over,
});
const empty = { attempts: [], reports: [], mockRuns: [], notebook: [] };

describe('parseImport', () => {
  it('reads a version 2 backup and a version 1 backup', () => {
    expect(parseImport(file({ attempts: [attempt({ id: 3 })] })).attempts).toHaveLength(1);
    const v1 = parseImport({ app: 'pte-superior-trainer', version: 1, exportedAt: '2026-11-01T00:00:00Z', settings: {}, attempts: [attempt()], reports: [] });
    expect(v1).toMatchObject({ version: 1, mockRuns: [], notebook: [], plan: null });
  });

  it('refuses another app’s file, an unknown version, and broken records, saying where', () => {
    expect(() => parseImport({ app: 'other' })).toThrow(/not a PTE Superior Trainer backup/);
    expect(() => parseImport(file({ version: 9 }))).toThrow(/version/);
    expect(() => parseImport(file({ attempts: [attempt({ type: 'not-a-type' as never })] }))).toThrow(/attempts\.0\.type/);
    expect(() => parseImport(file({ attempts: [attempt({ at: 'yesterday' })] }))).toThrow(/not a date/);
    expect(() => parseImport(null)).toThrow(/\(file\)/);
  });
});

describe('planImport', () => {
  it('skips records already here and adds the rest, without ids and without recordings', () => {
    const existing = { ...empty, attempts: [attempt({ id: 1 })] };
    const incoming = parseImport(file({ attempts: [attempt({ id: 1 }), attempt({ id: 2, at: '2026-12-01T11:00:00.000Z', hasRecording: true })] }));
    const { write, summary } = planImport(existing, incoming);
    expect(write.attempts).toEqual([attempt({ at: '2026-12-01T11:00:00.000Z', hasRecording: false })]);
    expect(summary).toMatchObject({ attempts: 1, skipped: 1 });
  });

  it('does not duplicate within the file itself', () => {
    const incoming = parseImport(
      file({
        attempts: [attempt(), attempt()],
        reports: [{ itemId: 'x', type: 'mc-single-reading', reason: 'Other', note: '', at: '2026-12-01T00:00:00Z' }, { itemId: 'x', type: 'mc-single-reading', reason: 'Other', note: '', at: '2026-12-01T00:00:00Z' }],
        mockRuns: [run(), run({ id: 8 })],
      }),
    );
    const { summary } = planImport(empty, incoming);
    expect(summary).toEqual({ attempts: 1, reports: 1, mockRuns: 1, notebook: 0, skipped: 3 });
  });

  it('remaps mock runs: a known run keeps its local id, a new one is added (a running one as abandoned)', () => {
    const existing = { ...empty, mockRuns: [run({ id: 42 })] };
    const incoming = parseImport(file({ mockRuns: [run({ id: 7 }), run({ id: 9, startedAt: '2026-12-02T09:00:00.000Z', status: 'in-progress' }), run({ id: undefined, startedAt: '2026-12-03T09:00:00.000Z' })] }));
    const { write } = planImport(existing, incoming);
    expect(write.existingRunIds).toEqual(new Map([[7, 42]]));
    expect(write.runs.map((r) => [r.fileId, r.run.status, 'id' in r.run])).toEqual([
      [9, 'abandoned', false],
      [undefined, 'finished', false],
    ]);
    const known = planImport(existing, parseImport(file({ mockRuns: [run({ id: undefined })] })));
    expect(known.write.existingRunIds.size).toBe(0);
  });

  it('keeps the newer copy of a notebook word', () => {
    const word = { key: 'w#1', itemId: 'w', type: 'write-from-dictation' as const, heard: 'a', typed: null, context: '_', box: 2, due: '2026-12-03', misses: 1, reviews: 1 };
    const existing = { ...empty, notebook: [{ ...word, updatedAt: '2026-12-02T00:00:00.000Z' }] };
    const newer = planImport(existing, parseImport(file({ notebook: [{ ...word, box: 3, updatedAt: '2026-12-03T00:00:00.000Z' }] })));
    expect(newer.write.notebook.map((e) => e.box)).toEqual([3]);
    const older = planImport(existing, parseImport(file({ notebook: [{ ...word, updatedAt: '2026-12-01T00:00:00.000Z' }] })));
    expect(older.summary).toMatchObject({ notebook: 0, skipped: 1 });
  });
});

describe('mergePlan', () => {
  const scores = { listening: 60, reading: 62, writing: 75, speaking: 80 };
  it('keeps dates and results set here, and fills in what is missing', () => {
    const local = { startDate: '2026-12-01', testDate: null, results: { start: { date: '2026-12-01', scores } } };
    const incoming = { startDate: '2026-11-01', testDate: '2027-02-01', results: { start: { date: '2026-11-01', scores }, midpoint: { date: '2027-01-01', scores } } };
    expect(mergePlan(local, incoming)).toEqual({ startDate: '2026-12-01', testDate: '2027-02-01', results: { start: local.results.start, midpoint: incoming.results.midpoint } });
    expect(mergePlan(local, null)).toBe(local);
  });
});
