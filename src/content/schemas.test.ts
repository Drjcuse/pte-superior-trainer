import { describe, expect, it } from 'vitest';
import { displayedText, gaps, spokenText } from './markup.ts';
import { CONTENT_TYPE_IDS, contentSchemas, type ContentTypeId } from './schemas.ts';
import { validateContent } from './validate.ts';

/** A plain passage of exactly n words. */
const passage = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const point = (p: string) => ({ point: p, keywords: [p] });
const meta = { difficulty: 'C1', topic: 'science' } as const;
const voice = { voice: 'uk-female', speed: 1 } as const;
const chart = {
  kind: 'bar',
  title: 'Rainfall by city',
  yLabel: 'Rainfall',
  unit: 'mm',
  categories: ['Perth', 'Hobart'],
  series: [{ name: '2024', values: [730, 615] }],
};
const one = [
  { text: 'First', correct: true },
  { text: 'Second', correct: false },
  { text: 'Third', correct: false },
];
const many = [
  { text: 'A', correct: true },
  { text: 'B', correct: true },
  { text: 'C', correct: false },
  { text: 'D', correct: false },
  { text: 'E', correct: false },
];

const valid: Record<ContentTypeId, Record<string, unknown>> = {
  'read-aloud': { id: 'ra-001', type: 'read-aloud', ...meta, text: passage(60) },
  'repeat-sentence': { id: 'rs-001', type: 'repeat-sentence', ...meta, audio: { ...voice, text: passage(10) } },
  'describe-image': {
    id: 'di-001',
    type: 'describe-image',
    ...meta,
    image: chart,
    rubric: { mainTrend: point('Perth is wetter'), comparison: point('115 mm gap'), conclusion: point('west is wetter') },
    modelAnswer: passage(80),
  },
  'retell-lecture': {
    id: 'rl-001',
    type: 'retell-lecture',
    ...meta,
    audio: { ...voice, text: passage(200) },
    rubric: { topic: point('glaciers'), keyPoints: [point('a'), point('b'), point('c')] },
    modelAnswer: passage(80),
  },
  'answer-short-question': {
    id: 'asq-001',
    type: 'answer-short-question',
    ...meta,
    audio: { ...voice, text: 'What do we call a period of ten years?' },
    acceptedAnswers: ['decade', 'a decade'],
  },
  'summarize-group-discussion': {
    id: 'sgd-001',
    type: 'summarize-group-discussion',
    ...meta,
    audio: {
      speed: 1,
      turns: [
        { speaker: 'Ana', voice: 'uk-female', text: passage(120) },
        { speaker: 'Ben', voice: 'uk-male', text: passage(120) },
        { speaker: 'Cy', voice: 'us-male', text: passage(120) },
      ],
    },
    rubric: {
      topic: point('library hours'),
      speakers: ['Ana', 'Ben', 'Cy'].map((speaker) => ({ speaker, points: [point('view')] })),
      agreements: [point('longer hours help')],
      disagreements: [],
    },
    modelAnswer: passage(150),
  },
  'respond-to-situation': {
    id: 'rts-001',
    type: 'respond-to-situation',
    ...meta,
    audio: { ...voice, text: passage(60) },
    rubric: { relationship: 'formal', greetings: ['Good morning'], request: point('extension'), reason: point('illness') },
    modelAnswer: passage(80),
  },
  'summarize-written-text': {
    id: 'swt-001',
    type: 'summarize-written-text',
    ...meta,
    passage: passage(300),
    contentPoints: [point('a'), point('b')],
    modelAnswer: `${passage(40)}.`,
  },
  'write-essay': {
    id: 'we-001',
    type: 'write-essay',
    ...meta,
    prompt: 'Some people think cities should ban cars. Do you agree?',
    contentPoints: [point('a'), point('b'), point('c')],
    modelAnswer: passage(250),
  },
  'fib-dropdown': {
    id: 'fib-rw-001',
    type: 'fib-dropdown',
    ...meta,
    text: 'Tides {{rise}} and {{fall}} because the moon {{pulls}} the sea.',
    distractors: [
      ['raise', 'risen', 'rose'],
      ['fell', 'fallen', 'fail'],
      ['pushes', 'pulled', 'pull'],
    ],
  },
  'mc-multiple-reading': {
    id: 'mcm-r-001',
    type: 'mc-multiple-reading',
    ...meta,
    passage: passage(350),
    question: 'Which are true?',
    options: many,
    explanation: 'A and B are stated.',
  },
  'reorder-paragraphs': {
    id: 'ro-001',
    type: 'reorder-paragraphs',
    ...meta,
    paragraphs: ['First idea.', 'Then this.', 'After that.', 'Finally this.'],
  },
  'fib-drag-drop': {
    id: 'fib-r-001',
    type: 'fib-drag-drop',
    ...meta,
    text: 'Bees {{carry}} pollen, which lets plants {{reproduce}} and {{spread}}.',
    distractors: ['wither', 'borrow'],
  },
  'mc-single-reading': {
    id: 'mcs-r-001',
    type: 'mc-single-reading',
    ...meta,
    passage: passage(110),
    question: 'What is the main idea?',
    options: one,
    explanation: 'Stated in the first sentence.',
  },
  'summarize-spoken-text': {
    id: 'sst-001',
    type: 'summarize-spoken-text',
    ...meta,
    audio: { ...voice, text: passage(180) },
    contentPoints: [point('a'), point('b'), point('c')],
    modelAnswer: passage(60),
  },
  'mc-multiple-listening': {
    id: 'mcm-l-001',
    type: 'mc-multiple-listening',
    ...meta,
    audio: { ...voice, text: passage(250) },
    question: 'Which are true?',
    options: many,
    explanation: 'A and B are stated.',
  },
  'fib-listening': {
    id: 'fib-l-001',
    type: 'fib-listening',
    ...meta,
    audio: { ...voice, text: `${passage(100)} the {{glacier}} has {{retreated}} every {{decade}}` },
  },
  'highlight-correct-summary': {
    id: 'hcs-001',
    type: 'highlight-correct-summary',
    ...meta,
    audio: { ...voice, text: passage(150) },
    options: one,
    explanation: 'Only the first covers both points.',
  },
  'mc-single-listening': {
    id: 'mcs-l-001',
    type: 'mc-single-listening',
    ...meta,
    audio: { ...voice, text: passage(100) },
    question: 'What does the speaker conclude?',
    options: one,
    explanation: 'Stated at the end.',
  },
  'select-missing-word': {
    id: 'smw-001',
    type: 'select-missing-word',
    ...meta,
    audio: { ...voice, text: passage(100) },
    options: one,
  },
  'highlight-incorrect-words': {
    id: 'hiw-001',
    type: 'highlight-incorrect-words',
    ...meta,
    audio: { ...voice, text: `${passage(60)} the {{coast|cost}} was {{mapped|matched}} in {{detail|retail}}` },
  },
  'write-from-dictation': {
    id: 'wfd-001',
    type: 'write-from-dictation',
    ...meta,
    audio: { ...voice, text: 'The library closes early on public holidays this year.' },
  },
};

const accepts = (type: ContentTypeId, item: unknown) => contentSchemas[type].safeParse(item).success;

describe('content schemas', () => {
  it.each(CONTENT_TYPE_IDS)('accepts a well-formed %s item', (type) => {
    const result = contentSchemas[type].safeParse(valid[type]);
    expect(result.error?.issues).toBeUndefined();
  });

  it.each(CONTENT_TYPE_IDS)('rejects a %s item with an unknown field', (type) => {
    expect(accepts(type, { ...valid[type], extra: true })).toBe(false);
  });

  it('enforces the word limits from the spec', () => {
    expect(accepts('read-aloud', { ...valid['read-aloud'], text: passage(61) })).toBe(false);
    expect(accepts('summarize-written-text', { ...valid['summarize-written-text'], passage: passage(301) })).toBe(false);
    expect(accepts('mc-single-reading', { ...valid['mc-single-reading'], passage: passage(111) })).toBe(false);
    expect(accepts('respond-to-situation', { ...valid['respond-to-situation'], audio: { ...voice, text: passage(61) } })).toBe(false);
    expect(accepts('reorder-paragraphs', { ...valid['reorder-paragraphs'], paragraphs: [passage(40), passage(40), passage(30), 'x y'] })).toBe(false);
  });

  it('rejects audio scripts far outside the spec duration', () => {
    expect(accepts('write-from-dictation', { ...valid['write-from-dictation'], audio: { ...voice, text: passage(30) } })).toBe(false);
    expect(accepts('summarize-spoken-text', { ...valid['summarize-spoken-text'], audio: { ...voice, text: passage(60) } })).toBe(false);
  });

  it('requires model answers that would earn full Form marks', () => {
    const swt = valid['summarize-written-text'];
    expect(accepts('summarize-written-text', { ...swt, modelAnswer: `${passage(76)}.` })).toBe(false);
    expect(accepts('summarize-written-text', { ...swt, modelAnswer: 'One sentence here. And a second one.' })).toBe(false);
    expect(accepts('write-essay', { ...valid['write-essay'], modelAnswer: passage(199) })).toBe(false);
    expect(accepts('summarize-spoken-text', { ...valid['summarize-spoken-text'], modelAnswer: passage(71) })).toBe(false);
  });

  it('checks answer keys', () => {
    const noneCorrect = one.map((o) => ({ ...o, correct: false }));
    expect(accepts('mc-single-reading', { ...valid['mc-single-reading'], options: noneCorrect })).toBe(false);
    const oneCorrect = many.map((o, i) => ({ ...o, correct: i === 0 }));
    expect(accepts('mc-multiple-reading', { ...valid['mc-multiple-reading'], options: oneCorrect })).toBe(false);
    expect(accepts('fib-dropdown', { ...valid['fib-dropdown'], distractors: [['rise', 'risen', 'rose'], ['a', 'b', 'c'], ['d', 'e', 'f']] })).toBe(false);
    expect(accepts('fib-dropdown', { ...valid['fib-dropdown'], distractors: [['a', 'b', 'c']] })).toBe(false);
    expect(accepts('fib-drag-drop', { ...valid['fib-drag-drop'], distractors: [] })).toBe(false);
    expect(accepts('highlight-incorrect-words', { ...valid['highlight-incorrect-words'], audio: { ...voice, text: `${passage(60)} {{a}} {{b}} {{c}}` } })).toBe(false);
  });

  it('needs three speakers with three different voices in a group discussion', () => {
    const sgd = valid['summarize-group-discussion'] as { audio: { speed: number; turns: { speaker: string; voice: string; text: string }[] } };
    const sameVoice = sgd.audio.turns.map((t) => ({ ...t, voice: 'uk-female' }));
    expect(accepts('summarize-group-discussion', { ...sgd, audio: { speed: 1, turns: sameVoice } })).toBe(false);
    const twoSpeakers = sgd.audio.turns.map((t) => (t.speaker === 'Cy' ? { ...t, speaker: 'Ben', voice: 'uk-male' } : t));
    expect(accepts('summarize-group-discussion', { ...sgd, audio: { speed: 1, turns: twoSpeakers } })).toBe(false);
  });

  it('rejects an id that does not match the item type', () => {
    expect(accepts('read-aloud', { ...valid['read-aloud'], id: 'rs-001' })).toBe(false);
  });
});

describe('gap markup', () => {
  const text = 'The {{coast|cost}} was {{mapped}} twice.';

  it('reads the gaps and both renderings', () => {
    expect(gaps(text)).toEqual([{ answer: 'coast', displayed: 'cost' }, { answer: 'mapped' }]);
    expect(spokenText(text)).toBe('The coast was mapped twice.');
    expect(displayedText(text)).toBe('The cost was mapped twice.');
  });
});

describe('validateContent', () => {
  it('counts valid items per type', () => {
    const { errors, counts } = validateContent([
      { directory: 'read-aloud', path: 'content/read-aloud/a.json', data: [valid['read-aloud']] },
      { directory: 'write-from-dictation', path: 'content/write-from-dictation/a.json', data: [valid['write-from-dictation']] },
    ]);
    expect(errors).toEqual([]);
    expect(counts['read-aloud']).toBe(1);
    expect(counts['write-from-dictation']).toBe(1);
    expect(counts['repeat-sentence']).toBe(0);
  });

  it('reports invalid items, duplicate ids, unknown directories and non-array files', () => {
    const { errors } = validateContent([
      { directory: 'read-aloud', path: 'a.json', data: [valid['read-aloud'], valid['read-aloud'], { id: 'ra-002' }] },
      { directory: 'not-a-type', path: 'b.json', data: [] },
      { directory: 'read-aloud', path: 'c.json', data: {} },
    ]);
    expect(errors).toHaveLength(4);
    expect(errors.join('\n')).toContain('already used');
    expect(errors.join('\n')).toContain('not an item type');
    expect(errors.join('\n')).toContain('JSON array');
  });
});
