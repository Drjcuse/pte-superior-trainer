import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import type { ContentItem } from '../content/schemas.ts';
import { scoreObjective, scoreWriting } from './score.ts';

const meta = { difficulty: 'C1', topic: 'science' } as const;
const voice = { voice: 'uk-female', speed: 1 } as const;
const option = (text: string, correct = false) => ({ text, correct });

describe('scoring an objective response', () => {
  it('multiple answers: explains that wrong options cancel correct ones', () => {
    const item: ContentItem<'mc-multiple-reading'> = {
      id: 'mcm-r-900', type: 'mc-multiple-reading', ...meta, passage: 'p', question: 'q', explanation: 'e',
      options: [option('a', true), option('b', true), option('c'), option('d'), option('e')],
    };
    const outcome = scoreObjective(item, { kind: 'choices', selected: [0, 1, 2] }, defaultConfig);
    expect(outcome).toMatchObject({ score: 1, max: 2 });
    expect(outcome.notes[0]).toContain('each wrong option cancels a correct one');
    expect(scoreObjective(item, { kind: 'choices', selected: [0, 1] }, defaultConfig)).toMatchObject({ score: 2, notes: [] });
  });

  it('single answer: 1 for the correct option, 0 for none', () => {
    const item: ContentItem<'select-missing-word'> = {
      id: 'smw-900', type: 'select-missing-word', ...meta, audio: { ...voice, text: 'x' },
      options: [option('a'), option('b', true), option('c')],
    };
    expect(scoreObjective(item, { kind: 'choices', selected: [1] }, defaultConfig).score).toBe(1);
    expect(scoreObjective(item, { kind: 'choices', selected: [] }, defaultConfig).score).toBe(0);
  });

  it('re-order: counts correct adjacent pairs', () => {
    const item: ContentItem<'reorder-paragraphs'> = { id: 'ro-900', type: 'reorder-paragraphs', ...meta, paragraphs: ['a', 'b', 'c', 'd'] };
    expect(scoreObjective(item, { kind: 'order', order: [2, 3, 0, 1] }, defaultConfig)).toMatchObject({ score: 2, max: 3 });
  });

  it('blanks: picked words must match exactly; typed words follow the case setting', () => {
    const dropdown: ContentItem<'fib-dropdown'> = {
      id: 'fib-rw-900', type: 'fib-dropdown', ...meta, text: 'A {{rise}} and a {{fall}} then a {{turn}}.',
      distractors: [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']],
    };
    const picked = scoreObjective(dropdown, { kind: 'blanks', values: ['rise', 'e', null] }, defaultConfig);
    expect(picked).toMatchObject({ score: 1, max: 3 });
    expect(picked.notes).toEqual(['Blank 2: the answer is "fall", not "e".', 'Blank 3: the answer is "turn".']);

    const typed: ContentItem<'fib-listening'> = { id: 'fib-l-900', type: 'fib-listening', ...meta, audio: { ...voice, text: 'The {{glacier}} has {{retreated}} this {{decade}}.' } };
    const values = ['Glacier', 'retreated', 'decad'];
    expect(scoreObjective(typed, { kind: 'blanks', values }, defaultConfig).score).toBe(2);
    expect(scoreObjective(typed, { kind: 'blanks', values }, { ...defaultConfig, typedAnswersCaseSensitive: true }).score).toBe(1);
  });

  it('highlight incorrect words: indexes of the changed words, minus wrong clicks', () => {
    const item: ContentItem<'highlight-incorrect-words'> = {
      id: 'hiw-900', type: 'highlight-incorrect-words', ...meta, audio: { ...voice, text: 'The {{coast|cost}} was {{mapped|matched}} in {{detail|retail}}.' },
    };
    expect(scoreObjective(item, { kind: 'words', selected: [1, 3, 5] }, defaultConfig)).toMatchObject({ score: 3, max: 3 });
    expect(scoreObjective(item, { kind: 'words', selected: [1, 0, 2] }, defaultConfig).score).toBe(0);
  });

  it('dictation: lists the missed words and follows the word-order setting', () => {
    const item: ContentItem<'write-from-dictation'> = { id: 'wfd-900', type: 'write-from-dictation', ...meta, audio: { ...voice, text: 'All assignments are due on Friday.' } };
    const outcome = scoreObjective(item, { kind: 'text', text: 'friday all assignment are due' }, defaultConfig);
    expect(outcome).toMatchObject({ score: 4, max: 6, notes: ['Missing or misspelled: assignments, on.'] });
    expect(scoreObjective(item, { kind: 'text', text: 'friday all assignment are due' }, { ...defaultConfig, wfdOrderSensitive: true }).score).toBe(3);
  });
});

describe('scoring a writing response', () => {
  const swt: ContentItem<'summarize-written-text'> = {
    id: 'swt-900', type: 'summarize-written-text', ...meta,
    passage: 'Glaciers in the Quenby range are retreating, which raises the sea level and threatens coastal cities.',
    contentPoints: [
      { point: 'Glaciers are retreating', keywords: ['glaciers', 'retreating'] },
      { point: 'Sea level rises and threatens cities', keywords: ['sea level', 'cities'] },
    ],
    modelAnswer: 'x',
  };
  const known = (word: string) => !['retreeting', 'quenby'].includes(word.toLowerCase());
  const good = 'Glaciers in the Quenby range are retreating, which raises the sea level and threatens coastal cities.';

  it('labels Form as exact, Grammar as a weak estimate and the rest as estimates', () => {
    const outcome = scoreWriting(swt, good, defaultConfig, known);
    expect(outcome.lines.map((line) => [line.label, line.confidence])).toEqual([
      ['Content', 'estimate'],
      ['Form', 'exact'],
      ['Grammar', 'estimate (weak)'],
      ['Vocabulary', 'estimate'],
    ]);
    expect(outcome).toMatchObject({ score: 9, max: 9, notes: [] });
  });

  it('zeroes the item on Form 0 and says why', () => {
    const outcome = scoreWriting(swt, `${good} It is a serious problem for cities.`, defaultConfig, known);
    expect(outcome.score).toBe(0);
    expect(outcome.notes).toContain('Form 0: it is not one single sentence.');
    expect(outcome.notes).toContain('Form is 0, so the whole item scores 0.');
  });

  it('deducts Grammar for a missing final full stop and reports misspellings', () => {
    const outcome = scoreWriting(swt, 'Glaciers are retreeting, which raises the sea level and threatens cities', defaultConfig, known);
    expect(outcome.lines.find((line) => line.label === 'Grammar')?.score).toBe(1);
    expect(outcome.notes).toContain('Spelling to check: retreeting.');
    expect(outcome.notes).toContain('Grammar checks: missing end punctuation.');
  });

  it('warns about template risk and Content 0 for a response with nothing from the passage', () => {
    const outcome = scoreWriting(swt, 'This topic has both advantages and disadvantages in this modern world.', defaultConfig, known);
    expect(outcome.score).toBe(0);
    expect(outcome.notes.join(' ')).toContain('Template risk');
    expect(outcome.notes).toContain('Content is 0, so the whole item scores 0.');
  });

  it('scores all seven essay traits', () => {
    const essay: ContentItem<'write-essay'> = { id: 'we-900', type: 'write-essay', ...meta, prompt: 'Should cities ban cars?', contentPoints: swt.contentPoints, modelAnswer: 'x' };
    const outcome = scoreWriting(essay, 'Cities should ban cars.', defaultConfig, known);
    expect(outcome.lines).toHaveLength(7);
    expect(outcome.max).toBe(26);
    const sst: ContentItem<'summarize-spoken-text'> = { id: 'sst-900', type: 'summarize-spoken-text', ...meta, audio: { ...voice, text: swt.passage }, contentPoints: swt.contentPoints, modelAnswer: 'x' };
    expect(scoreWriting(sst, good, defaultConfig, known).max).toBe(12);
  });
});
