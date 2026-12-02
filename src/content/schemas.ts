import { z } from 'zod';
import { countWords } from '../lib/text.ts';
import { itemSpec } from '../spec/index.ts';
import type { ItemTypeId } from '../spec/schema.ts';
import { gaps, hasMalformedMarkup, spokenText } from './markup.ts';

export type ContentTypeId = Exclude<ItemTypeId, 'personal-introduction'>;

export const TOPICS = [
  'science',
  'health',
  'environment',
  'economics',
  'history',
  'education',
  'technology',
  'arts',
  'society',
] as const;
export const DIFFICULTIES = ['B2', 'C1', 'C2'] as const;

/** Abstract voice slots; scripts/generate-audio maps each to a real TTS voice. */
export const VOICES = ['uk-female', 'uk-male', 'us-female', 'us-male', 'au-male'] as const;

/**
 * Speaking rate used to estimate audio length from a script before the MP3 exists
 * (150 words per minute at speed 1). Real durations are checked when audio is generated.
 */
export const WORDS_PER_SECOND = 2.5;
const DURATION_TOLERANCE = 0.2;

export function estimateSeconds(text: string, speed: number): number {
  return countWords(spokenText(text)) / (WORDS_PER_SECOND * speed);
}

// ---------- shared building blocks ----------

const text = z.string().trim().min(1);

const plainText = text.refine((t) => !/[{}]/.test(t), 'gap markup is not allowed in this field');

function maxWords(type: ContentTypeId) {
  const limit = itemSpec(type).input.maxWords;
  if (limit === undefined) throw new Error(`Spec for "${type}" has no word limit`);
  return plainText.refine((t) => countWords(t) <= limit, `must be at most ${limit} words`);
}

/** A point a rater expects, with the words that show a response covered it. */
const contentPoint = z.strictObject({
  point: plainText,
  keywords: z.array(plainText).min(1),
});

const speed = z.number().min(0.8).max(1.2);

function withinAudioRange(type: ContentTypeId, script: string, rate: number, ctx: z.RefinementCtx) {
  const range = itemSpec(type).input.audioSeconds;
  if (!range) return;
  const seconds = estimateSeconds(script, rate);
  if (seconds < range.min * (1 - DURATION_TOLERANCE) || seconds > range.max * (1 + DURATION_TOLERANCE)) {
    ctx.addIssue({
      code: 'custom',
      message: `audio is about ${seconds.toFixed(0)} s; the spec allows ${range.min}-${range.max} s`,
    });
  }
}

/** One speaker. `markup` allows {{gap}} syntax in the script. */
function monologue(type: ContentTypeId, options: { markup?: boolean } = {}) {
  return z
    .strictObject({ voice: z.enum(VOICES), speed, text: options.markup ? text : plainText })
    .superRefine((audio, ctx) => {
      if (hasMalformedMarkup(audio.text)) ctx.addIssue({ code: 'custom', message: 'malformed gap markup' });
      withinAudioRange(type, audio.text, audio.speed, ctx);
    });
}

function hasDuplicates(values: string[]): boolean {
  const seen = new Set(values.map((v) => v.trim().toLowerCase()));
  return seen.size !== values.length;
}

const option = z.strictObject({ text: plainText, correct: z.boolean() });

const singleAnswerOptions = z
  .array(option)
  .min(3)
  .max(5)
  .refine((o) => o.filter((x) => x.correct).length === 1, 'exactly one option must be correct')
  .refine((o) => !hasDuplicates(o.map((x) => x.text)), 'options must be distinct');

const multipleAnswerOptions = z
  .array(option)
  .min(5)
  .max(7)
  .refine((o) => o.filter((x) => x.correct).length >= 2, 'at least two options must be correct')
  .refine((o) => o.some((x) => !x.correct), 'at least one option must be wrong')
  .refine((o) => !hasDuplicates(o.map((x) => x.text)), 'options must be distinct');

/** A model answer whose word count sits in the top Form band of the item's spec. */
function modelAnswerInTopBand(type: ContentTypeId) {
  const form = itemSpec(type).scoring.form;
  if (!form) throw new Error(`Spec for "${type}" has no form rule`);
  const top = form.bands.reduce((best, band) => (band.score > best.score ? band : best));
  return plainText
    .refine((t) => {
      const n = countWords(t);
      return n >= top.minWords && n <= top.maxWords;
    }, `model answer must be ${top.minWords}-${top.maxWords} words`)
    .refine(
      (t) => !form.singleSentence || (t.match(/[.!?](?=\s|$)/g) ?? []).length === 1,
      'model answer must be a single sentence with one full stop',
    );
}

function gapCount(min: number, max: number) {
  return (value: string, ctx: z.RefinementCtx) => {
    const found = gaps(value);
    if (hasMalformedMarkup(value)) ctx.addIssue({ code: 'custom', message: 'malformed gap markup' });
    if (found.length < min || found.length > max) {
      ctx.addIssue({ code: 'custom', message: `needs ${min}-${max} gaps, found ${found.length}` });
    }
  };
}

function gappedText(type: ContentTypeId, min: number, max: number) {
  const limit = itemSpec(type).input.maxWords;
  return text.superRefine(gapCount(min, max)).refine(
    (t) => limit === undefined || countWords(spokenText(t)) <= limit,
    `must be at most ${limit} words`,
  );
}

function base<T extends ContentTypeId>(type: T) {
  const prefix = itemSpec(type).abbr.toLowerCase();
  return {
    id: z.string().regex(new RegExp(`^${prefix}-\\d{3}$`), `id must look like "${prefix}-001"`),
    type: z.literal(type),
    difficulty: z.enum(DIFFICULTIES),
    topic: z.enum(TOPICS),
  };
}

// ---------- Describe Image visuals (rendered from data, so scoring can check figures) ----------

const seriesChart = z
  .strictObject({
    kind: z.enum(['bar', 'line']),
    title: plainText,
    xLabel: plainText.optional(),
    yLabel: plainText,
    unit: z.string(),
    categories: z.array(plainText).min(2),
    series: z.array(z.strictObject({ name: plainText, values: z.array(z.number()) })).min(1),
  })
  .refine((c) => c.series.every((s) => s.values.length === c.categories.length), 'each series needs one value per category');

const pieChart = z.strictObject({
  kind: z.literal('pie'),
  title: plainText,
  unit: z.string(),
  slices: z.array(z.strictObject({ label: plainText, value: z.number().positive() })).min(3),
});

const tableChart = z
  .strictObject({
    kind: z.literal('table'),
    title: plainText,
    columns: z.array(plainText).min(2),
    rows: z.array(z.array(z.union([z.string(), z.number()]))).min(2),
  })
  .refine((t) => t.rows.every((r) => r.length === t.columns.length), 'each row needs one cell per column');

const processDiagram = z.strictObject({
  kind: z.literal('process'),
  title: plainText,
  cyclic: z.boolean(),
  steps: z.array(z.strictObject({ label: plainText, detail: plainText.optional() })).min(3),
});

/** A simple plan: labelled rectangles on a 100 x 100 grid. */
const mapPlan = z.strictObject({
  kind: z.literal('map'),
  title: plainText,
  regions: z
    .array(
      z.strictObject({
        label: plainText,
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
        width: z.number().positive().max(100),
        height: z.number().positive().max(100),
      }),
    )
    .min(3),
});

export const visualSchema = z.union([seriesChart, pieChart, tableChart, processDiagram, mapPlan]);
export type Visual = z.infer<typeof visualSchema>;

// ---------- one schema per item type ----------

const readAloud = z.strictObject({ ...base('read-aloud'), text: maxWords('read-aloud') });

const repeatSentence = z.strictObject({ ...base('repeat-sentence'), audio: monologue('repeat-sentence') });

const describeImage = z.strictObject({
  ...base('describe-image'),
  image: visualSchema,
  rubric: z.strictObject({ mainTrend: contentPoint, comparison: contentPoint, conclusion: contentPoint }),
  modelAnswer: plainText,
});

const retellLecture = z.strictObject({
  ...base('retell-lecture'),
  audio: monologue('retell-lecture'),
  image: visualSchema.optional(),
  rubric: z.strictObject({ topic: contentPoint, keyPoints: z.array(contentPoint).min(3) }),
  modelAnswer: plainText,
});

const answerShortQuestion = z.strictObject({
  ...base('answer-short-question'),
  audio: monologue('answer-short-question'),
  image: visualSchema.optional(),
  acceptedAnswers: z.array(plainText).min(1),
});

const summarizeGroupDiscussion = z
  .strictObject({
    ...base('summarize-group-discussion'),
    audio: z.strictObject({
      speed,
      turns: z.array(z.strictObject({ speaker: plainText, voice: z.enum(VOICES), text: plainText })).min(3),
    }),
    rubric: z.strictObject({
      topic: contentPoint,
      speakers: z.array(z.strictObject({ speaker: plainText, points: z.array(contentPoint).min(1) })),
      agreements: z.array(contentPoint),
      disagreements: z.array(contentPoint),
    }),
    modelAnswer: plainText,
  })
  .superRefine((item, ctx) => {
    const required = itemSpec('summarize-group-discussion').input.speakers ?? 3;
    const voiceBySpeaker = new Map<string, Set<string>>();
    for (const turn of item.audio.turns) {
      voiceBySpeaker.set(turn.speaker, (voiceBySpeaker.get(turn.speaker) ?? new Set()).add(turn.voice));
    }
    const voices = [...voiceBySpeaker.values()];
    if (voiceBySpeaker.size !== required) {
      ctx.addIssue({ code: 'custom', message: `needs exactly ${required} speakers` });
    }
    if (voices.some((v) => v.size !== 1) || new Set(voices.map((v) => [...v][0])).size !== voices.length) {
      ctx.addIssue({ code: 'custom', message: 'each speaker needs one voice, different from the others' });
    }
    const rubricSpeakers = item.rubric.speakers.map((s) => s.speaker).toSorted();
    if (rubricSpeakers.join('|') !== [...voiceBySpeaker.keys()].toSorted().join('|')) {
      ctx.addIssue({ code: 'custom', message: 'the rubric must cover every speaker exactly once' });
    }
    if (item.rubric.agreements.length + item.rubric.disagreements.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'the rubric needs at least one agreement or disagreement' });
    }
    const script = item.audio.turns.map((t) => t.text).join(' ');
    withinAudioRange('summarize-group-discussion', script, item.audio.speed, ctx);
  });

const respondToSituation = z
  .strictObject({
    ...base('respond-to-situation'),
    /** The situation is both shown as text and played once. */
    audio: monologue('respond-to-situation'),
    rubric: z.strictObject({
      relationship: z.enum(['formal', 'semi-formal', 'informal']),
      greetings: z.array(plainText).min(1),
      request: contentPoint,
      reason: contentPoint,
    }),
    modelAnswer: plainText,
  })
  .refine((item) => maxWords('respond-to-situation').safeParse(item.audio.text).success, {
    message: `situation must be at most ${itemSpec('respond-to-situation').input.maxWords} words`,
    path: ['audio', 'text'],
  });

const summarizeWrittenText = z.strictObject({
  ...base('summarize-written-text'),
  passage: maxWords('summarize-written-text'),
  contentPoints: z.array(contentPoint).min(2),
  modelAnswer: modelAnswerInTopBand('summarize-written-text'),
});

const writeEssay = z.strictObject({
  ...base('write-essay'),
  prompt: plainText,
  contentPoints: z.array(contentPoint).min(3),
  modelAnswer: modelAnswerInTopBand('write-essay'),
});

const fibDropdown = z
  .strictObject({
    ...base('fib-dropdown'),
    text: gappedText('fib-dropdown', 3, 6),
    /** Wrong options for each gap, in gap order. */
    distractors: z.array(z.array(plainText).length(3)),
  })
  .superRefine((item, ctx) => {
    const answers = gaps(item.text).map((g) => g.answer);
    if (item.distractors.length !== answers.length) {
      ctx.addIssue({ code: 'custom', message: 'needs one distractor list per gap' });
      return;
    }
    item.distractors.forEach((list, i) => {
      if (hasDuplicates([...list, answers[i] ?? ''])) {
        ctx.addIssue({ code: 'custom', message: `gap ${i + 1}: options must be distinct and exclude the answer` });
      }
    });
  });

const mcMultipleReading = z.strictObject({
  ...base('mc-multiple-reading'),
  passage: maxWords('mc-multiple-reading'),
  question: plainText,
  options: multipleAnswerOptions,
  explanation: plainText,
});

const reorderParagraphs = z
  .strictObject({
    ...base('reorder-paragraphs'),
    /** In the correct order; the app shuffles them for display. */
    paragraphs: z.array(plainText).min(4).max(5),
  })
  .refine((item) => countWords(item.paragraphs.join(' ')) <= (itemSpec('reorder-paragraphs').input.maxWords ?? Infinity), {
    message: `paragraphs must total at most ${itemSpec('reorder-paragraphs').input.maxWords} words`,
  })
  .refine((item) => !hasDuplicates(item.paragraphs), 'paragraphs must be distinct');

const fibDragDrop = z
  .strictObject({
    ...base('fib-drag-drop'),
    text: gappedText('fib-drag-drop', 3, 5),
    /** Extra words in the bank: it must hold more words than there are gaps. */
    distractors: z.array(plainText).min(1),
  })
  .refine((item) => !hasDuplicates([...gaps(item.text).map((g) => g.answer), ...item.distractors]), 'word bank entries must be distinct');

const mcSingleReading = z.strictObject({
  ...base('mc-single-reading'),
  passage: maxWords('mc-single-reading'),
  question: plainText,
  options: singleAnswerOptions,
  explanation: plainText,
});

const summarizeSpokenText = z.strictObject({
  ...base('summarize-spoken-text'),
  audio: monologue('summarize-spoken-text'),
  contentPoints: z.array(contentPoint).min(3),
  modelAnswer: modelAnswerInTopBand('summarize-spoken-text'),
});

const mcMultipleListening = z.strictObject({
  ...base('mc-multiple-listening'),
  audio: monologue('mc-multiple-listening'),
  question: plainText,
  options: multipleAnswerOptions,
  explanation: plainText,
});

const singleWord = (value: string) => countWords(value) === 1;

const fibListening = z
  .strictObject({
    ...base('fib-listening'),
    /** The script with each blanked word written as {{word}}. */
    audio: monologue('fib-listening', { markup: true }),
  })
  .superRefine((item, ctx) => {
    gapCount(3, 7)(item.audio.text, ctx);
    if (gaps(item.audio.text).some((g) => g.displayed !== undefined || !singleWord(g.answer))) {
      ctx.addIssue({ code: 'custom', message: 'each gap must be one word, written {{word}}' });
    }
  });

const highlightCorrectSummary = z.strictObject({
  ...base('highlight-correct-summary'),
  audio: monologue('highlight-correct-summary'),
  options: singleAnswerOptions,
  explanation: plainText,
});

const mcSingleListening = z.strictObject({
  ...base('mc-single-listening'),
  audio: monologue('mc-single-listening'),
  question: plainText,
  options: singleAnswerOptions,
  explanation: plainText,
});

const selectMissingWord = z.strictObject({
  ...base('select-missing-word'),
  /** The script up to, and not including, the final word or phrase the beep replaces. */
  audio: monologue('select-missing-word'),
  /** The correct option is the missing ending. */
  options: singleAnswerOptions,
});

const highlightIncorrectWords = z
  .strictObject({
    ...base('highlight-incorrect-words'),
    /** The script with each changed word written as {{spoken|displayed}}. */
    audio: monologue('highlight-incorrect-words', { markup: true }),
  })
  .superRefine((item, ctx) => {
    gapCount(3, 7)(item.audio.text, ctx);
    const valid = gaps(item.audio.text).every(
      (g) =>
        g.displayed !== undefined &&
        singleWord(g.answer) &&
        singleWord(g.displayed) &&
        g.answer.toLowerCase() !== g.displayed.toLowerCase(),
    );
    if (!valid) {
      ctx.addIssue({ code: 'custom', message: 'each change must be {{spoken|displayed}} with two different single words' });
    }
  });

const writeFromDictation = z.strictObject({
  ...base('write-from-dictation'),
  audio: monologue('write-from-dictation'),
});

export const contentSchemas = {
  'read-aloud': readAloud,
  'repeat-sentence': repeatSentence,
  'describe-image': describeImage,
  'retell-lecture': retellLecture,
  'answer-short-question': answerShortQuestion,
  'summarize-group-discussion': summarizeGroupDiscussion,
  'respond-to-situation': respondToSituation,
  'summarize-written-text': summarizeWrittenText,
  'write-essay': writeEssay,
  'fib-dropdown': fibDropdown,
  'mc-multiple-reading': mcMultipleReading,
  'reorder-paragraphs': reorderParagraphs,
  'fib-drag-drop': fibDragDrop,
  'mc-single-reading': mcSingleReading,
  'summarize-spoken-text': summarizeSpokenText,
  'mc-multiple-listening': mcMultipleListening,
  'fib-listening': fibListening,
  'highlight-correct-summary': highlightCorrectSummary,
  'mc-single-listening': mcSingleListening,
  'select-missing-word': selectMissingWord,
  'highlight-incorrect-words': highlightIncorrectWords,
  'write-from-dictation': writeFromDictation,
} satisfies Record<ContentTypeId, z.ZodType>;

export type ContentItem<T extends ContentTypeId = ContentTypeId> = z.infer<(typeof contentSchemas)[T]>;

export const CONTENT_TYPE_IDS = Object.keys(contentSchemas) as ContentTypeId[];

export function isContentTypeId(value: string): value is ContentTypeId {
  return value in contentSchemas;
}
