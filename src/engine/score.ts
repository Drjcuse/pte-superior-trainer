import type { Transcript } from '../asr/protocol.ts';
import type { AppConfig } from '../config.ts';
import { gaps, spokenText, transcriptWords } from '../content/markup.ts';
import type { ContentItem, Visual } from '../content/schemas.ts';
import {
  checklist,
  EXACT,
  estimateContent,
  estimateDevelopment,
  estimateFluency,
  estimateGrammar,
  estimateLinguisticRange,
  estimatePronunciation,
  estimateVocabulary,
  findSpellingErrors,
  scoreAdjacentPairs,
  scoreBlanks,
  scoreDescribeImage,
  scoreDictation,
  scoreForm,
  scoreGroupDiscussion,
  scorePlusMinus,
  scoreReadAloudContent,
  scoreRepeatSentenceContent,
  scoreRespondToSituation,
  scoreRetellLecture,
  scoreShortAnswer,
  scoreSingle,
  scoreSpelling,
  templateRisk,
  totalTraits,
  type Check,
  type CarriedPronunciation,
  type ContentPoint,
  type Fluency,
  type Pause,
  type Score,
} from '../scoring/index.ts';
import type { TraitId } from '../spec/schema.ts';

/** How far to trust a number: an official rule applied exactly, or a heuristic. */
export type Confidence = 'exact' | 'estimate' | 'estimate (weak)' | 'carried from RA/RS';

export interface ScoreLine extends Score {
  label: string;
  confidence: Confidence;
  /** The trait this line scores, when it is one of the item's traits. */
  trait?: TraitId;
}

export interface Outcome extends Score {
  lines: ScoreLine[];
  /** Traits shown as "n/a": not estimated, and left out of the score and the maximum. */
  unavailable?: { label: string; reason: string }[];
  /** Why points were lost, in plain words. */
  notes: string[];
}

export type ObjectiveItem = ContentItem<
  | 'fib-dropdown'
  | 'mc-multiple-reading'
  | 'reorder-paragraphs'
  | 'fib-drag-drop'
  | 'mc-single-reading'
  | 'mc-multiple-listening'
  | 'fib-listening'
  | 'highlight-correct-summary'
  | 'mc-single-listening'
  | 'select-missing-word'
  | 'highlight-incorrect-words'
  | 'write-from-dictation'
>;
export type WritingItem = ContentItem<'summarize-written-text' | 'write-essay' | 'summarize-spoken-text'>;

/**
 * The response shape for each objective item:
 * choices = option indexes; blanks = one entry per gap; order = paragraph indexes in the
 * order the user placed them; words = indexes of clicked transcript words; text = typed.
 */
export type ObjectiveResponse =
  | { kind: 'choices'; selected: number[] }
  | { kind: 'blanks'; values: (string | null)[] }
  | { kind: 'order'; order: number[] }
  | { kind: 'words'; selected: number[] }
  | { kind: 'text'; text: string };

type TypedConfig = Pick<AppConfig, 'wfdOrderSensitive' | 'typedAnswersCaseSensitive' | 'typedAnswersPunctuationSensitive'>;

function exact(score: Score, notes: string[] = []): Outcome {
  return { ...score, lines: [{ ...score, label: 'Score', confidence: 'exact' }], notes };
}

function correctIndexes(options: readonly { correct: boolean }[]): number[] {
  return options.flatMap((option, index) => (option.correct ? [index] : []));
}

/** Scores an objective item exactly as the official rule states. */
export function scoreObjective(item: ObjectiveItem, response: ObjectiveResponse, config: TypedConfig): Outcome {
  const typed = { caseSensitive: config.typedAnswersCaseSensitive, punctuationSensitive: config.typedAnswersPunctuationSensitive };
  const choices = response.kind === 'choices' ? response.selected : [];
  const values = response.kind === 'blanks' ? response.values : [];

  switch (item.type) {
    case 'mc-multiple-reading':
    case 'mc-multiple-listening': {
      const result = scorePlusMinus(choices, correctIndexes(item.options));
      const notes = result.wrong > 0 ? [`${result.right} correct and ${result.wrong} wrong: each wrong option cancels a correct one.`] : [];
      return exact(result, notes);
    }
    case 'mc-single-reading':
    case 'mc-single-listening':
    case 'highlight-correct-summary':
    case 'select-missing-word':
      return exact(scoreSingle(choices[0] ?? null, correctIndexes(item.options)[0]));
    case 'reorder-paragraphs': {
      const order = response.kind === 'order' ? response.order : [];
      return exact(scoreAdjacentPairs(order, item.paragraphs.map((_, index) => index)));
    }
    case 'fib-dropdown':
    case 'fib-drag-drop':
    case 'fib-listening': {
      const text = item.type === 'fib-listening' ? item.audio.text : item.text;
      const answers = gaps(text).map((gap) => gap.answer);
      const result = scoreBlanks(values, answers, item.type === 'fib-listening' ? typed : EXACT);
      const notes = answers.flatMap((answer, i) =>
        result.correct[i] ? [] : [`Blank ${i + 1}: the answer is "${answer}"${values[i] ? `, not "${values[i]}"` : ''}.`],
      );
      return exact(result, notes);
    }
    case 'highlight-incorrect-words': {
      const changed = transcriptWords(item.audio.text).flatMap((word, index) => (word.changedFrom ? [index] : []));
      const result = scorePlusMinus(response.kind === 'words' ? response.selected : [], changed);
      const notes = result.wrong > 0 ? [`${result.right} correct and ${result.wrong} wrong: each wrong word cancels a correct one.`] : [];
      return exact(result, notes);
    }
    case 'write-from-dictation': {
      const result = scoreDictation(response.kind === 'text' ? response.text : '', item.audio.text, {
        ...typed,
        orderSensitive: config.wfdOrderSensitive,
      });
      return exact(result, result.missed.length > 0 ? [`Missing or misspelled: ${result.missed.join(', ')}.`] : []);
    }
  }
}

export const TRAIT_LABELS: Record<TraitId, string> = {
  content: 'Content',
  pronunciation: 'Pronunciation',
  'oral-fluency': 'Oral Fluency',
  vocabulary: 'Vocabulary',
  form: 'Form',
  grammar: 'Grammar',
  'development-structure-coherence': 'Development, Structure & Coherence',
  'general-linguistic-range': 'General Linguistic Range',
  'vocabulary-range': 'Vocabulary Range',
  spelling: 'Spelling',
};

const FORM_FAILURES = {
  'word-count': 'the word count is outside the allowed range',
  'not-one-sentence': 'it is not one single sentence',
  'all-caps': 'it is written in capitals',
  'no-punctuation': 'it has no punctuation',
  bullets: 'it is written as bullet points',
  'very-short-sentences': 'it is made of very short sentences',
} as const;

function writingMaterial(item: WritingItem): { source: string; points: ContentPoint[]; prompt: string } {
  switch (item.type) {
    case 'summarize-written-text':
      return { source: item.passage, points: item.contentPoints, prompt: item.passage };
    case 'summarize-spoken-text':
      return { source: spokenText(item.audio.text), points: item.contentPoints, prompt: spokenText(item.audio.text) };
    case 'write-essay':
      return { source: item.prompt, points: item.contentPoints, prompt: item.prompt };
  }
}

/**
 * Scores a writing response. Form is the official rule applied exactly; every other
 * trait is a heuristic estimate and is labelled as one.
 */
export function scoreWriting(
  item: WritingItem,
  text: string,
  config: Pick<AppConfig, 'heuristics'>,
  isKnownWord: (word: string) => boolean,
): Outcome {
  const { source, points, prompt } = writingMaterial(item);
  const notes: string[] = [];
  const form = scoreForm(item.type, text, config);
  const grammar = estimateGrammar(text);
  const misspelled = findSpellingErrors(text, isKnownWord, [source]);

  const traits: Partial<Record<TraitId, Score>> = {
    content: estimateContent(text, points, item.type === 'write-essay' ? 6 : 4, config),
    form,
    grammar,
    vocabulary: estimateVocabulary(text),
    'vocabulary-range': estimateVocabulary(text),
    spelling: scoreSpelling(misspelled.length),
    'development-structure-coherence': estimateDevelopment(text, prompt),
    'general-linguistic-range': estimateLinguisticRange(text),
  };
  const confidence: Partial<Record<TraitId, Confidence>> = { form: 'exact', grammar: 'estimate (weak)' };

  const total = totalTraits(item.type, traits);
  const lines = total.traitIds.map((id) => ({
    ...traits[id]!,
    label: TRAIT_LABELS[id],
    confidence: confidence[id] ?? ('estimate' as const),
    trait: id,
  }));

  if (form.failures.length > 0) notes.push(`Form 0: ${form.failures.map((f) => FORM_FAILURES[f]).join('; ')}.`);
  if (total.zeroedBy) notes.push(`${TRAIT_LABELS[total.zeroedBy]} is 0, so the whole item scores 0.`);
  if (misspelled.length > 0) notes.push(`Spelling to check: ${misspelled.join(', ')}.`);
  if (grammar.issues.length > 0) notes.push(`Grammar checks: ${[...new Set(grammar.issues)].join(', ').replaceAll('-', ' ')}.`);
  const risk = templateRisk(text, [source, ...points.flatMap((p) => [p.point, ...p.keywords])], config);
  if (risk.risk) notes.push('Template risk - this may score Content 0: most sentences carry nothing specific to this prompt.');

  return { score: total.score, max: total.max, lines, notes };
}

// ---------- spoken responses ----------

export type SpeakingItem = ContentItem<
  | 'read-aloud'
  | 'repeat-sentence'
  | 'describe-image'
  | 'retell-lecture'
  | 'answer-short-question'
  | 'summarize-group-discussion'
  | 'respond-to-situation'
>;

export interface SpeakingOutcome extends Outcome {
  /** Open tasks: the content checklist, which the learner can correct by hand. */
  checks: Check[];
  fluency: Fluency | null;
}

type SpeakingConfig = Pick<AppConfig, 'readAloudContentMax' | 'repeatSentenceZeroBelowShare' | 'fluency' | 'heuristics'>;

function visualText(image: Visual): string[] {
  switch (image.kind) {
    case 'bar':
    case 'line':
      return [image.title, image.yLabel, ...image.categories, ...image.series.map((s) => s.name)];
    case 'pie':
      return [image.title, ...image.slices.map((s) => s.label)];
    case 'table':
      return [image.title, ...image.columns, ...image.rows.flat().map(String)];
    case 'process':
      return [image.title, ...image.steps.flatMap((s) => [s.label, s.detail ?? ''])];
    case 'map':
      return [image.title, ...image.regions.map((r) => r.label)];
  }
}

function fluencyNotes(fluency: Fluency, config: SpeakingConfig): string[] {
  const notes = fluency.hesitations.map((h) => `Hesitation: a ${h.seconds.toFixed(1)} s pause after "${h.afterWord}".`);
  if (fluency.fillers.length > 0) notes.push(`Fillers: ${fluency.fillers.join(', ')}.`);
  if (fluency.repetitions.length > 0) notes.push(`Repeated: ${fluency.repetitions.join(', ')}.`);
  if (fluency.falseStarts.length > 0) notes.push(`False starts: ${fluency.falseStarts.join(', ')}.`);
  if (!fluency.paceInBand && fluency.wordsPerMinute > 0) {
    notes.push(`Pace ${fluency.wordsPerMinute} words per minute; the target is ${config.fluency.wpmMin}-${config.fluency.wpmMax}.`);
  }
  return notes;
}

/**
 * Scores a spoken response from its transcript. Everything here is an estimate: the
 * words come from a speech recogniser, Oral Fluency is a count of pauses, repeats and
 * restarts, and Pronunciation (the weakest) only reflects whether expected words were
 * recognised. That needs a fixed text, so Read Aloud and Repeat Sentence measure it and
 * the open tasks carry the learner's recent RA/RS mean (`carried`), or show n/a without one.
 * `corrections` holds checklist items the learner has ticked or unticked by hand.
 */
export function scoreSpeaking(
  item: SpeakingItem,
  transcript: Transcript,
  pauses: readonly Pause[],
  config: SpeakingConfig,
  corrections: Readonly<Record<string, boolean>> = {},
  carried: CarriedPronunciation | null = null,
): SpeakingOutcome {
  if (item.type === 'answer-short-question') {
    const result = scoreShortAnswer(transcript.text, item.acceptedAnswers);
    return {
      ...result,
      lines: [{ ...result, label: TRAIT_LABELS.vocabulary, confidence: 'estimate', trait: 'vocabulary' }],
      notes: result.score === 0 ? [`Accepted: ${item.acceptedAnswers.join(', ')}.`] : [],
      checks: [],
      fluency: null,
    };
  }

  const fluency = estimateFluency(transcript.words, pauses, config);
  const notes: string[] = [];
  const traits: Partial<Record<TraitId, Score>> = { 'oral-fluency': fluency };
  let checks: Check[] = [];
  let material: string[] = [];
  let pronunciationFrom: Confidence = 'estimate (weak)';

  if (item.type === 'read-aloud' || item.type === 'repeat-sentence') {
    const content =
      item.type === 'read-aloud'
        ? scoreReadAloudContent(item.text, transcript.text, config)
        : scoreRepeatSentenceContent(item.audio.text, transcript.text, config);
    const expected = content.ops.filter((op) => op.kind !== 'insert');
    traits.content = content;
    traits.pronunciation = estimatePronunciation(content.matched, expected.length);
    const missed = expected.flatMap((op) => (op.kind === 'match' ? [] : [op.reference]));
    if (missed.length > 0) notes.push(`Not recognised: ${missed.slice(0, 12).join(', ')}${missed.length > 12 ? '…' : ''}.`);
    const added = content.ops.flatMap((op) => (op.kind === 'insert' ? [op.spoken] : []));
    if (added.length > 0) notes.push(`Extra words: ${added.slice(0, 12).join(', ')}.`);
  } else {
    switch (item.type) {
      case 'describe-image':
        checks = scoreDescribeImage(item, transcript.text, config).checks;
        material = visualText(item.image);
        break;
      case 'retell-lecture':
        checks = scoreRetellLecture(item, transcript.text, config).checks;
        material = [item.audio.text];
        break;
      case 'summarize-group-discussion':
        checks = scoreGroupDiscussion(item, transcript.text, config).checks;
        material = item.audio.turns.map((turn) => turn.text);
        break;
      case 'respond-to-situation':
        checks = scoreRespondToSituation(item, transcript.text, config).checks;
        material = [item.audio.text];
        break;
    }
    checks = checks.map((check) => ({ ...check, met: corrections[check.id] ?? check.met }));
    traits.content = checklist(checks);
    if (carried) {
      traits.pronunciation = { score: carried.score, max: carried.max };
      pronunciationFrom = 'carried from RA/RS';
      notes.push(
        `Pronunciation is carried from your Read Aloud and Repeat Sentence answers (mean ${carried.mean.toFixed(1)} of 5 over the last ${carried.samples}), not measured on this answer.`,
      );
    }
    if (templateRisk(transcript.text, material, config).risk) {
      notes.push('Template risk - this may score Content 0: most sentences carry nothing specific to this prompt.');
    }
  }

  const unavailable: TraitId[] = traits.pronunciation ? [] : ['pronunciation'];
  const total = totalTraits(item.type, traits, unavailable);
  const confidence: Partial<Record<TraitId, Confidence>> = { pronunciation: pronunciationFrom };
  const lines = total.traitIds.map((id) => ({
    ...traits[id]!,
    label: TRAIT_LABELS[id],
    confidence: confidence[id] ?? ('estimate' as const),
    trait: id,
  }));

  if (total.zeroedBy) notes.unshift(`${TRAIT_LABELS[total.zeroedBy]} is 0, so the whole item scores 0.`);
  notes.push(...fluencyNotes(fluency, config));
  if (unavailable.length > 0) {
    notes.push('Pronunciation is n/a: this task has no fixed text to measure it by, and there are no scored Read Aloud or Repeat Sentence answers to carry it from yet. The score is out of 11, not 16.');
  }
  const unavailableLines = unavailable.map((id) => ({ label: TRAIT_LABELS[id], reason: 'no Read Aloud or Repeat Sentence history yet' }));
  return { score: total.score, max: total.max, lines, unavailable: unavailableLines, notes, checks, fluency };
}
