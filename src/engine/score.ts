import type { AppConfig } from '../config.ts';
import { gaps, spokenText, transcriptWords } from '../content/markup.ts';
import type { ContentItem } from '../content/schemas.ts';
import {
  EXACT,
  estimateContent,
  estimateDevelopment,
  estimateGrammar,
  estimateLinguisticRange,
  estimateVocabulary,
  findSpellingErrors,
  scoreAdjacentPairs,
  scoreBlanks,
  scoreDictation,
  scoreForm,
  scorePlusMinus,
  scoreSingle,
  scoreSpelling,
  templateRisk,
  totalTraits,
  type ContentPoint,
  type Score,
} from '../scoring/index.ts';
import type { TraitId } from '../spec/schema.ts';

/** How far to trust a number: an official rule applied exactly, or a heuristic. */
export type Confidence = 'exact' | 'estimate' | 'estimate (weak)';

export interface ScoreLine extends Score {
  label: string;
  confidence: Confidence;
}

export interface Outcome extends Score {
  lines: ScoreLine[];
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

const TRAIT_LABELS: Record<TraitId, string> = {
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
  }));

  if (form.failures.length > 0) notes.push(`Form 0: ${form.failures.map((f) => FORM_FAILURES[f]).join('; ')}.`);
  if (total.zeroedBy) notes.push(`${TRAIT_LABELS[total.zeroedBy]} is 0, so the whole item scores 0.`);
  if (misspelled.length > 0) notes.push(`Spelling to check: ${misspelled.join(', ')}.`);
  if (grammar.issues.length > 0) notes.push(`Grammar checks: ${[...new Set(grammar.issues)].join(', ').replaceAll('-', ' ')}.`);
  const risk = templateRisk(text, [source, ...points.flatMap((p) => [p.point, ...p.keywords])], config);
  if (risk.risk) notes.push('Template risk - this may score Content 0: most sentences carry nothing specific to this prompt.');

  return { score: total.score, max: total.max, lines, notes };
}
