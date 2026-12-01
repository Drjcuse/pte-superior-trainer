import type { AppConfig } from '../config.ts';

export type SilenceEvent = 'none' | 'speech' | 'stop-no-speech' | 'stop-silence';

/**
 * Decides when a speaker has gone silent. It first measures the room: loudness frames
 * fed to `calibrate` during the countdown set the noise floor, and speech is anything
 * well above that floor. It holds no audio objects, only numbers, so it can be tested.
 */
export class SilenceDetector {
  private readonly config: AppConfig['silence'];
  private readonly cutoffMs: number | null;
  private readonly floorFrames: number[] = [];
  private startedAt = 0;
  private loudSince: number | null = null;
  private lastSpeechAt: number | null = null;

  /** cutoffMs null = never stop for silence (only report speech). */
  constructor(config: AppConfig['silence'], cutoffMs: number | null) {
    this.config = config;
    this.cutoffMs = cutoffMs;
  }

  /** Feed room-noise loudness (RMS, 0-1) before the recording starts. */
  calibrate(rms: number): void {
    this.floorFrames.push(rms);
  }

  /** The room's noise floor: the median calibration frame (a cough does not move it). */
  get noiseFloor(): number {
    const sorted = this.floorFrames.toSorted((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
  }

  /** Loudness above this counts as speech. */
  get threshold(): number {
    return Math.max(this.noiseFloor * this.config.thresholdRatio, this.config.minThresholdRms);
  }

  get hasSpoken(): boolean {
    return this.lastSpeechAt !== null;
  }

  start(nowMs: number): void {
    this.startedAt = nowMs;
    this.loudSince = null;
    this.lastSpeechAt = null;
  }

  /** Feed one loudness frame during the recording. */
  frame(rms: number, nowMs: number): SilenceEvent {
    if (rms >= this.threshold) {
      this.loudSince ??= nowMs;
      if (nowMs - this.loudSince >= this.config.minSpeechMs) {
        this.lastSpeechAt = nowMs;
        return 'speech';
      }
    } else {
      this.loudSince = null;
    }
    const quietSince = this.lastSpeechAt ?? this.startedAt;
    if (this.cutoffMs !== null && nowMs - quietSince >= this.cutoffMs) {
      return this.hasSpoken ? 'stop-silence' : 'stop-no-speech';
    }
    return 'none';
  }
}
