import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import type { ContentItem } from '../content/schemas.ts';
import { scoreObjective, scoreSpeaking, scoreWriting } from './score.ts';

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

describe('scoring a spoken response', () => {
  /** A transcript spoken evenly at 150 words per minute. */
  const said = (text: string) => ({
    text,
    words: text.split(' ').filter(Boolean).map((word, i) => ({ text: ` ${word}`, start: 0.5 + i * 0.4, end: 0.9 + i * 0.4 })),
  });
  const ra: ContentItem<'read-aloud'> = { id: 'ra-900', type: 'read-aloud', ...meta, text: 'The museum opens at nine on every weekday in summer.' };

  it('Read Aloud: content from the words recognised, pronunciation labelled as the weakest estimate', () => {
    const outcome = scoreSpeaking(ra, said('the museum opens at nine on every weekday in summer'), [], defaultConfig);
    expect(outcome).toMatchObject({ score: 20, max: 20 });
    expect(outcome.lines.map((line) => [line.label, line.score, line.confidence])).toEqual([
      ['Content', 10, 'estimate'],
      ['Pronunciation', 5, 'estimate (weak)'],
      ['Oral Fluency', 5, 'estimate'],
    ]);
  });

  it('Read Aloud: lists missed and extra words and the hesitation', () => {
    const transcript = said('the museum opens at at nine on every single weekday summer');
    // A 0.8 s silence after "opens": every later word moves back by that much.
    transcript.words = transcript.words.map((word, i) => (i > 2 ? { ...word, start: word.start + 0.8, end: word.end + 0.8 } : word));
    const outcome = scoreSpeaking(ra, transcript, [{ startMs: 1700, endMs: 2500 }], defaultConfig);
    expect(outcome.notes).toContain('Not recognised: in.');
    expect(outcome.notes).toContain('Extra words: at, single.');
    expect(outcome.notes).toContain('Repeated: at.');
    expect(outcome.notes.join(' ')).toContain('Hesitation: a 0.8 s pause after "opens"');
    expect(outcome.fluency?.score).toBe(3);
  });

  it('Repeat Sentence: one omitted word of ten gives Content 2; silence zeroes the item', () => {
    const rs: ContentItem<'repeat-sentence'> = { id: 'rs-900', type: 'repeat-sentence', ...meta, audio: { ...voice, text: ra.text } };
    const outcome = scoreSpeaking(rs, said('the museum opens at nine on every weekday summer'), [], defaultConfig);
    expect(outcome.lines[0]).toMatchObject({ label: 'Content', score: 2, max: 3 });
    expect(outcome.max).toBe(13);
    const silent = scoreSpeaking(rs, { text: '', words: [] }, [], defaultConfig);
    expect(silent.score).toBe(0);
    expect(silent.notes[0]).toBe('Content is 0, so the whole item scores 0.');
  });

  it('Answer Short Question: 1 for an accepted answer, otherwise 0 with the answer shown', () => {
    const asq: ContentItem<'answer-short-question'> = { id: 'asq-900', type: 'answer-short-question', ...meta, audio: { ...voice, text: 'q' }, acceptedAnswers: ['decade'] };
    expect(scoreSpeaking(asq, said('A decade.'), [], defaultConfig)).toMatchObject({ score: 1, max: 1, fluency: null });
    expect(scoreSpeaking(asq, said('a century'), [], defaultConfig)).toMatchObject({ score: 0, notes: ['Accepted: decade.'] });
  });

  const di: ContentItem<'describe-image'> = {
    id: 'di-900', type: 'describe-image', ...meta,
    image: { kind: 'bar', title: 'Annual rainfall', yLabel: 'Rainfall', unit: 'mm', categories: ['Darwin', 'Perth'], series: [{ name: '2024', values: [1720, 730] }] },
    rubric: {
      mainTrend: { point: 'Darwin is wettest', keywords: ['Darwin', 'wettest'] },
      comparison: { point: 'More than double Perth', keywords: ['double', 'Perth'] },
      conclusion: { point: 'The north is wetter', keywords: ['north'] },
    },
    modelAnswer: 'x',
  };

  const fullDescription = said('This bar chart shows Darwin is the wettest at 1,720 mm, double Perth at 730 mm, so the north is wetter.');

  it('open tasks without RA/RS history: content from the checklist, pronunciation n/a, total out of 11', () => {
    const outcome = scoreSpeaking(di, fullDescription, [], defaultConfig);
    expect(outcome.lines.map((line) => line.label)).toEqual(['Content', 'Oral Fluency']);
    expect(outcome.unavailable).toEqual([{ label: 'Pronunciation', reason: 'no Read Aloud or Repeat Sentence history yet' }]);
    expect(outcome.checks.filter((c) => !c.met)).toEqual([]);
    expect(outcome.fluency).toMatchObject({ score: 5 });
    expect(outcome).toMatchObject({ score: 11, max: 11 });
    expect(outcome.checks.every((check) => check.met)).toBe(true);
    expect(outcome.notes.at(-1)).toContain('Pronunciation is n/a');
  });

  const carried = { score: 4, max: 5, mean: 3.8, samples: 10 };

  it('open tasks with RA/RS history: pronunciation carried from RA/RS, total out of 16', () => {
    const outcome = scoreSpeaking(di, fullDescription, [], defaultConfig, {}, carried);
    expect(outcome.lines.map((line) => [line.label, line.score, line.max, line.confidence])).toEqual([
      ['Content', 6, 6, 'estimate'],
      ['Pronunciation', 4, 5, 'carried from RA/RS'],
      ['Oral Fluency', 5, 5, 'estimate'],
    ]);
    expect(outcome).toMatchObject({ score: 15, max: 16, unavailable: [] });
    expect(outcome.notes).toContain(
      'Pronunciation is carried from your Read Aloud and Repeat Sentence answers (mean 3.8 of 5 over the last 10), not measured on this answer.',
    );
    expect(outcome.notes.join(' ')).not.toContain('n/a');
  });

  it('open tasks with RA/RS history: Content 0 still zeroes the item, out of 16', () => {
    const outcome = scoreSpeaking(di, said('Something about the weather.'), [], defaultConfig, {}, carried);
    expect(outcome).toMatchObject({ score: 0, max: 16 });
    expect(outcome.notes[0]).toBe('Content is 0, so the whole item scores 0.');
  });

  it('Read Aloud ignores carried pronunciation and measures its own', () => {
    const outcome = scoreSpeaking(ra, said('the museum opens at nine on every weekday in summer'), [], defaultConfig, {}, { ...carried, score: 1 });
    expect(outcome.lines[1]).toMatchObject({ label: 'Pronunciation', score: 5, confidence: 'estimate (weak)', trait: 'pronunciation' });
  });

  it('open tasks: a check the learner corrects by hand changes Content', () => {
    const transcript = said('This bar chart shows Darwin is the wettest at 1,720 mm and Perth has 730 mm.');
    const before = scoreSpeaking(di, transcript, [], defaultConfig);
    const after = scoreSpeaking(di, transcript, [], defaultConfig, { conclusion: true });
    expect(before.checks.find((c) => c.id === 'conclusion')?.met).toBe(false);
    expect(after.lines[0]!.score).toBeGreaterThan(before.lines[0]!.score);
  });

  it('open tasks: a memorised answer is flagged and scores 0', () => {
    const outcome = scoreSpeaking(di, said('The given image is very informative. It provides a clear picture of the topic.'), [], defaultConfig);
    expect(outcome.score).toBe(0);
    expect(outcome.notes.join(' ')).toContain('Template risk');
  });

  it('scores the other three open tasks from their own rubrics', () => {
    const point = (p: string, ...keywords: string[]) => ({ point: p, keywords });
    const rl: ContentItem<'retell-lecture'> = { id: 'rl-900', type: 'retell-lecture', ...meta, audio: { ...voice, text: 'Cities are heat islands.' }, rubric: { topic: point('Heat islands', 'heat'), keyPoints: [point('a', 'concrete'), point('b', 'trees'), point('c', 'night')] }, modelAnswer: 'x' };
    expect(scoreSpeaking(rl, said('It was about heat and concrete.'), [], defaultConfig).checks.map((c) => c.met)).toEqual([true, true, false, false]);
    const rts: ContentItem<'respond-to-situation'> = { id: 'rts-900', type: 'respond-to-situation', ...meta, audio: { ...voice, text: 'Ask your tutor for an extension.' }, rubric: { relationship: 'formal', greetings: ['Good morning'], request: point('extension', 'extension'), reason: point('ill', 'ill') }, modelAnswer: 'x' };
    expect(scoreSpeaking(rts, said('Good morning, could I have an extension because I was ill, so an extension please.'), [], defaultConfig).checks.every((c) => c.met)).toBe(true);
    const sgd: ContentItem<'summarize-group-discussion'> = {
      id: 'sgd-900', type: 'summarize-group-discussion', ...meta,
      audio: { speed: 1, turns: [{ speaker: 'Ana', voice: 'uk-female', text: 'Open the library all night.' }] },
      rubric: { topic: point('Library hours', 'library'), speakers: [{ speaker: 'Ana', points: [point('all night', 'night')] }], agreements: [point('trial', 'trial')], disagreements: [] },
      modelAnswer: 'x',
    };
    expect(scoreSpeaking(sgd, said('They discussed the library and Ana wants it open all night.'), [], defaultConfig).checks.map((c) => c.met)).toEqual([true, true, false]);
  });
});
