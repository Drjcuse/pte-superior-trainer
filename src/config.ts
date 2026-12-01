/**
 * Rules Pearson has not published or confirmed. Each one is a setting, never a
 * hard-coded assumption. Defaults follow docs/pte-research-report.md.
 */
export interface AppConfig {
  /** Apply the 3-second silence cutoff to Summarize Group Discussion. */
  silenceCutoffOnSgd: boolean;
  /** Apply the 3-second silence cutoff to Respond to a Situation. */
  silenceCutoffOnRts: boolean;
  /** When the Respond to a Situation 10 s think time starts. */
  rtsPrepStarts: 'after-audio' | 'on-load';
  /** Read Aloud content maximum. Pearson gives no formula. */
  readAloudContentMax: 'words-in-passage';
  /** Write from Dictation: must words be in the original order to score? */
  wfdOrderSensitive: boolean;
  /** Write from Dictation and typed blanks: case and punctuation handling. */
  typedAnswersCaseSensitive: boolean;
  typedAnswersPunctuationSensitive: boolean;
  /** Spelling variants accepted as correct. */
  spellingVariants: { 'en-AU': boolean; 'en-GB': boolean; 'en-US': boolean };
  /** Pooled raw percentage -> reported scale (linear), plus a per-skill offset from calibration. */
  scale: { min: number; max: number };
  calibrationOffset: { listening: number; reading: number; writing: number; speaking: number };
}

export const defaultConfig: AppConfig = {
  silenceCutoffOnSgd: true,
  silenceCutoffOnRts: true,
  rtsPrepStarts: 'after-audio',
  readAloudContentMax: 'words-in-passage',
  wfdOrderSensitive: false,
  typedAnswersCaseSensitive: false,
  typedAnswersPunctuationSensitive: false,
  spellingVariants: { 'en-AU': true, 'en-GB': true, 'en-US': true },
  scale: { min: 10, max: 90 },
  calibrationOffset: { listening: 0, reading: 0, writing: 0, speaking: 0 },
};

/** Home Affairs score tables. Only the post-7-Aug-2025 tables apply to the current test. */
export const targetTables = {
  superior: { label: 'Superior (tests from 7 Aug 2025)', listening: 69, reading: 70, writing: 85, speaking: 88 },
  proficient: { label: 'Proficient (tests from 7 Aug 2025)', listening: 58, reading: 59, writing: 69, speaking: 76 },
  'superior-pre-2025': { label: 'Superior (tests to 6 Aug 2025)', listening: 79, reading: 79, writing: 79, speaking: 79 },
} as const;
export type TargetTableId = keyof typeof targetTables;
