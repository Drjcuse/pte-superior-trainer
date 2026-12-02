/**
 * Rules Pearson has not published or confirmed, and the thresholds behind every
 * heuristic estimate. Each one is a setting, never a hard-coded assumption.
 * Defaults follow the project research report.
 */
export type SpellingVariant = 'en-AU' | 'en-GB' | 'en-US';

export interface AppConfig {
  /** Apply the 3-second silence cutoff to Summarize Group Discussion. */
  silenceCutoffOnSgd: boolean;
  /** Apply the 3-second silence cutoff to Respond to a Situation. */
  silenceCutoffOnRts: boolean;
  /** When the Respond to a Situation 10 s think time starts. */
  rtsPrepStarts: 'after-audio' | 'on-load';
  /**
   * Read Aloud content maximum. Pearson gives no formula: the default is one point
   * per word in the passage; `fixed` uses a set maximum instead. Either way each
   * replaced, omitted or inserted word costs one point.
   */
  readAloudContentMax: { kind: 'words-in-passage' } | { kind: 'fixed'; max: number };
  /**
   * Repeat Sentence: a response with fewer than this share of the words, in
   * sequence, counts as "almost nothing" and scores Content 0.
   */
  repeatSentenceZeroBelowShare: number;
  /** Read Aloud recording time, which varies with passage length (no published formula). */
  readAloudResponseSeconds: { min: number; max: number };
  /** Pause before the audio starts on items with no stated preparation time. */
  audioLeadInSeconds: number;
  /** How the recorder decides the speaker has gone silent. */
  silence: {
    /** Speech is sound louder than the room's measured noise floor times this ratio. */
    thresholdRatio: number;
    /** The threshold never drops below this level (RMS, 0-1), even in a very quiet room. */
    minThresholdRms: number;
    /** Sound must stay above the threshold this long to count as speech. */
    minSpeechMs: number;
  };
  /** Oral Fluency estimate. */
  fluency: {
    /** Speaking pace that earns no deduction, in words per minute. */
    wpmMin: number;
    wpmMax: number;
    /** A silence inside a phrase longer than this counts as a hesitation. */
    pauseSeconds: number;
  };
  /**
   * Describe Image, Re-tell Lecture, Summarize Group Discussion and Respond to a Situation
   * have no fixed text to measure pronunciation by: they carry the mean of this many of the
   * newest Read Aloud / Repeat Sentence pronunciation estimates.
   */
  carriedPronunciationWindow: number;
  /** Speech recogniser: base is more accurate, tiny is a smaller download and faster. */
  asrModel: 'base.en' | 'tiny.en';
  /** Write from Dictation: must words be in the original order to score? */
  wfdOrderSensitive: boolean;
  /** Write from Dictation and typed blanks: case and punctuation handling. */
  typedAnswersCaseSensitive: boolean;
  typedAnswersPunctuationSensitive: boolean;
  /** Spelling variants accepted as correct. */
  spellingVariants: Record<SpellingVariant, boolean>;
  /** Pooled share -> reported scale (linear), plus a per-skill offset from calibration. */
  scale: { min: number; max: number };
  /**
   * How items combine into a skill estimate: each item as a fraction of its own maximum,
   * averaged equally (default), or raw points pooled (long items dominate; for comparison).
   */
  skillPooling: 'item-mean' | 'raw-points';
  /** Offset added per skill. Not edited directly: worked out from official results in the Plan view. */
  calibrationOffset: { listening: number; reading: number; writing: number; speaking: number };
  /** Add the calibration offsets (from her official Scored Practice Test results) to every estimate. */
  applyCalibration: boolean;
  /** The score table estimates are compared against. */
  targetTable: TargetTableId;
  /** Thresholds for the heuristic estimates. None of these come from Pearson. */
  heuristics: {
    /** A content point counts as covered when this share of its keywords appears. */
    keywordCoverage: number;
    /** Essay Form 0: the typical (median) sentence is shorter than this many words. */
    veryShortSentenceWords: number;
    /** Template risk: flagged when more than this share of sentences is generic. */
    templateRiskShare: number;
  };
}

export const defaultConfig: AppConfig = {
  silenceCutoffOnSgd: true,
  silenceCutoffOnRts: true,
  rtsPrepStarts: 'after-audio',
  readAloudContentMax: { kind: 'words-in-passage' },
  repeatSentenceZeroBelowShare: 0.1,
  readAloudResponseSeconds: { min: 30, max: 40 },
  audioLeadInSeconds: 3,
  silence: { thresholdRatio: 3, minThresholdRms: 0.01, minSpeechMs: 150 },
  fluency: { wpmMin: 140, wpmMax: 170, pauseSeconds: 0.5 },
  carriedPronunciationWindow: 10,
  asrModel: 'base.en',
  wfdOrderSensitive: false,
  typedAnswersCaseSensitive: false,
  typedAnswersPunctuationSensitive: false,
  spellingVariants: { 'en-AU': true, 'en-GB': true, 'en-US': true },
  scale: { min: 10, max: 90 },
  skillPooling: 'item-mean',
  calibrationOffset: { listening: 0, reading: 0, writing: 0, speaking: 0 },
  applyCalibration: false,
  targetTable: 'superior',
  heuristics: {
    keywordCoverage: 0.5,
    veryShortSentenceWords: 5,
    templateRiskShare: 0.5,
  },
};

/** Home Affairs score tables. Only the post-7-Aug-2025 tables apply to the current test. */
export const targetTables = {
  superior: { label: 'Superior (tests from 7 Aug 2025)', listening: 69, reading: 70, writing: 85, speaking: 88 },
  proficient: { label: 'Proficient (tests from 7 Aug 2025)', listening: 58, reading: 59, writing: 69, speaking: 76 },
  'superior-pre-2025': { label: 'Superior (tests to 6 Aug 2025)', listening: 79, reading: 79, writing: 79, speaking: 79 },
} as const;
export type TargetTableId = keyof typeof targetTables;
