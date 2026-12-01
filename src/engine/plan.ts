import type { AppConfig } from '../config.ts';
import type { ItemSpec } from '../spec/schema.ts';

/** One step of a speaking item, in the order the test runs them. */
export type Phase =
  /** "Beginning in N seconds". The microphone measures room noise meanwhile. */
  | { kind: 'countdown'; seconds: number }
  /** The prompt audio plays once. With `alongsideSeconds`, a countdown runs at the same time. */
  | { kind: 'audio'; alongsideSeconds?: number }
  | { kind: 'tone' }
  /** `silenceCutoffSeconds` null = the recording only ends at the time limit. */
  | { kind: 'record'; maxSeconds: number; silenceCutoffSeconds: number | null };

export interface ItemFacts {
  /** Words in the text to read, for timings that vary with length. */
  words: number;
  hasAudio: boolean;
}

type PlanConfig = Pick<
  AppConfig,
  'silenceCutoffOnSgd' | 'silenceCutoffOnRts' | 'rtsPrepStarts' | 'readAloudResponseSeconds' | 'audioLeadInSeconds'
>;

/** Seconds that grow with passage length, from `min` up to `max` at the item's word limit. */
export function secondsByLength(words: number, maxWords: number, range: { min: number; max: number }): number {
  const share = Math.min(1, Math.max(0, words / maxWords));
  return Math.round(range.min + (range.max - range.min) * share);
}

/**
 * The phase sequence for a recorded item, from the spec and the configurable unknowns:
 * countdown / audio in the right order, a tone unless the item has none, then the recording.
 */
export function planSpeaking(spec: ItemSpec, facts: ItemFacts, config: PlanConfig): Phase[] {
  const { prep, response, recording } = spec;
  if (response.kind !== 'record' || !recording) throw new Error(`"${spec.id}" is not a recorded item`);
  const maxWords = spec.input.maxWords ?? facts.words;
  const phases: Phase[] = [];

  const prepSeconds =
    prep.kind === 'fixed' ? prep.seconds : prep.kind === 'by-length' ? secondsByLength(facts.words, maxWords, { min: prep.minSeconds, max: prep.maxSeconds }) : 0;
  const prepAfterAudio = prep.kind === 'fixed' && prep.starts === 'after-audio';
  const prepWithAudio = spec.id === 'respond-to-situation' && config.rtsPrepStarts === 'on-load';

  if (facts.hasAudio) {
    if (prepWithAudio) phases.push({ kind: 'audio', alongsideSeconds: prepSeconds });
    else {
      if (config.audioLeadInSeconds > 0) phases.push({ kind: 'countdown', seconds: config.audioLeadInSeconds });
      phases.push({ kind: 'audio' });
      if (prepAfterAudio) phases.push({ kind: 'countdown', seconds: prepSeconds });
    }
  } else if (prepSeconds > 0) {
    phases.push({ kind: 'countdown', seconds: prepSeconds });
  }

  if (recording.tone) phases.push({ kind: 'tone' });

  const cutoffOff =
    (spec.id === 'summarize-group-discussion' && !config.silenceCutoffOnSgd) ||
    (spec.id === 'respond-to-situation' && !config.silenceCutoffOnRts);
  phases.push({
    kind: 'record',
    maxSeconds: response.maxSeconds ?? secondsByLength(facts.words, maxWords, config.readAloudResponseSeconds),
    silenceCutoffSeconds: cutoffOff ? null : recording.silenceCutoffSeconds,
  });
  return phases;
}
