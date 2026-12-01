import type { AppConfig } from '../config.ts';
import type { ContentItem, Visual } from '../content/schemas.ts';
import { coversAny, coversPoint } from './coverage.ts';
import type { Score } from './objective.ts';
import { LOOSE, spellingKey, tokens } from './tokens.ts';

/**
 * Content estimates for the four open speaking tasks. Human raters score these in the
 * real test; here each is a checklist built from the item's rubric data.
 */
export interface Check {
  id: string;
  label: string;
  met: boolean;
}

export interface Checklist extends Score {
  checks: Check[];
}

type HeuristicConfig = Pick<AppConfig, 'heuristics'>;

const CONTENT_MAX = 6;

/** Content from a list of checks. Also used after the learner corrects a check by hand. */
export function checklist(checks: Check[]): Checklist {
  const met = checks.filter((check) => check.met).length;
  return { score: Math.round((CONTENT_MAX * met) / checks.length), max: CONTENT_MAX, checks };
}

function saysAny(transcript: string, phrases: readonly string[]): boolean {
  const keys = (text: string) => tokens(text, LOOSE).map(spellingKey).join(' ');
  const spoken = ` ${keys(transcript)} `;
  return phrases.some((phrase) => spoken.includes(` ${keys(phrase)} `));
}

const IMAGE_TYPE_NAMES: Record<Visual['kind'], string[]> = {
  bar: ['bar chart', 'bar graph'],
  line: ['line graph', 'line chart'],
  pie: ['pie chart'],
  table: ['table'],
  process: ['process', 'diagram', 'cycle', 'flow chart', 'flowchart'],
  map: ['map', 'plan'],
};

/** The exact figures an image holds, or its labels when it has no numbers. */
export function imageFacts(image: Visual): { figures: number[]; labels: string[] } {
  switch (image.kind) {
    case 'bar':
    case 'line':
      return { figures: image.series.flatMap((s) => s.values), labels: [] };
    case 'pie':
      return { figures: image.slices.map((s) => s.value), labels: [] };
    case 'table':
      return { figures: image.rows.flat().filter((cell) => typeof cell === 'number'), labels: [] };
    case 'process':
      return { figures: [], labels: image.steps.map((s) => s.label) };
    case 'map':
      return { figures: [], labels: image.regions.map((r) => r.label) };
  }
}

function exactDetailsMentioned(image: Visual, transcript: string): number {
  const { figures, labels } = imageFacts(image);
  if (figures.length === 0) return labels.filter((label) => saysAny(transcript, [label])).length;
  const spoken = new Set((transcript.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, ''))));
  return new Set(figures.filter((figure) => spoken.has(figure))).size;
}

/** Describe Image: type named, main trend, at least two exact figures, a comparison, a conclusion. */
export function scoreDescribeImage(
  item: Pick<ContentItem<'describe-image'>, 'image' | 'rubric'>,
  transcript: string,
  config: HeuristicConfig,
): Checklist {
  return checklist([
    { id: 'image-type', label: 'Names the type of image', met: saysAny(transcript, IMAGE_TYPE_NAMES[item.image.kind]) },
    { id: 'main-trend', label: `Main trend: ${item.rubric.mainTrend.point}`, met: coversPoint(transcript, item.rubric.mainTrend, config) },
    { id: 'exact-figures', label: 'Gives at least two exact figures or labels', met: exactDetailsMentioned(item.image, transcript) >= 2 },
    { id: 'comparison', label: `Comparison: ${item.rubric.comparison.point}`, met: coversPoint(transcript, item.rubric.comparison, config) },
    { id: 'conclusion', label: `Conclusion: ${item.rubric.conclusion.point}`, met: coversPoint(transcript, item.rubric.conclusion, config) },
  ]);
}

/** Re-tell Lecture: the topic plus each key point tagged in the script. */
export function scoreRetellLecture(
  item: Pick<ContentItem<'retell-lecture'>, 'rubric'>,
  transcript: string,
  config: HeuristicConfig,
): Checklist {
  return checklist([
    { id: 'topic', label: `Topic: ${item.rubric.topic.point}`, met: coversPoint(transcript, item.rubric.topic, config) },
    ...item.rubric.keyPoints.map((point, i) => ({
      id: `key-point-${i + 1}`,
      label: point.point,
      met: coversPoint(transcript, point, config),
    })),
  ]);
}

/** Summarize Group Discussion: the topic, every speaker, and where they agree or disagree. */
export function scoreGroupDiscussion(
  item: Pick<ContentItem<'summarize-group-discussion'>, 'rubric'>,
  transcript: string,
  config: HeuristicConfig,
): Checklist {
  const { topic, speakers, agreements, disagreements } = item.rubric;
  return checklist([
    { id: 'topic', label: `Topic: ${topic.point}`, met: coversPoint(transcript, topic, config) },
    ...speakers.map((speaker) => ({
      id: `speaker-${speaker.speaker}`,
      label: `Covers ${speaker.speaker}'s view`,
      met: coversAny(transcript, speaker.points, config),
    })),
    {
      id: 'agreement',
      label: 'Captures where the speakers agree or disagree',
      met: coversAny(transcript, [...agreements, ...disagreements], config),
    },
  ]);
}

const FIRST_PERSON = ['i', "i'm", "i'd", "i've", "i'll", 'my', 'we', 'our'];
const POLITE = ['could', 'would', 'may', 'might', 'please', 'appreciate', 'grateful', 'wondering', 'sorry'];

/**
 * Respond to a Situation: a greeting that fits, the request early, a reason,
 * the request restated at the end, and first person with a polite form.
 */
export function scoreRespondToSituation(
  item: Pick<ContentItem<'respond-to-situation'>, 'rubric'>,
  transcript: string,
  config: HeuristicConfig,
): Checklist {
  const spoken = tokens(transcript, LOOSE);
  const firstHalf = spoken.slice(0, Math.ceil(spoken.length / 2)).join(' ');
  const lastThird = spoken.slice(Math.floor((spoken.length * 2) / 3)).join(' ');
  const { greetings, request, reason } = item.rubric;
  const requestEarly = coversPoint(firstHalf, request, config);
  return checklist([
    { id: 'greeting', label: 'Opens with a greeting that fits the relationship', met: saysAny(spoken.slice(0, 10).join(' '), greetings) },
    { id: 'request-early', label: `States the request early: ${request.point}`, met: requestEarly },
    { id: 'reason', label: `Gives the reason: ${reason.point}`, met: coversPoint(transcript, reason, config) },
    { id: 'request-restated', label: 'Restates the request at the end', met: requestEarly && coversPoint(lastThird, request, config) },
    {
      id: 'register',
      label: 'Uses the first person and a polite form',
      met: spoken.some((w) => FIRST_PERSON.includes(w)) && spoken.some((w) => POLITE.includes(w)),
    },
  ]);
}
