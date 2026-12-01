import type { Pause } from '../scoring/fluency.ts';
import type { Phase } from './plan.ts';

export type StopReason = 'time-limit' | 'silence' | 'no-speech' | 'finished-early';

export interface Recording {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  stopReason: StopReason;
  /** Silences inside the answer, measured from the microphone level. */
  pauses: Pause[];
}

export type RunStatus =
  | { phase: 'countdown'; secondsLeft: number }
  | { phase: 'audio'; secondsLeft?: number }
  | { phase: 'tone' }
  | { phase: 'recording'; elapsedMs: number; maxMs: number }
  | { phase: 'completed'; recording: Recording };

/** Everything the run needs from the browser, so the sequence can be tested without one. */
export interface RunnerDeps {
  /** Counts down, reporting whole seconds left. Room noise is measured meanwhile. */
  countdown(seconds: number, onTick: (secondsLeft: number) => void, signal: AbortSignal): Promise<void>;
  playAudio(signal: AbortSignal): Promise<void>;
  playTone(signal: AbortSignal): Promise<void>;
  record(
    limits: { maxSeconds: number; silenceCutoffSeconds: number | null },
    onProgress: (elapsedMs: number) => void,
    signal: AbortSignal,
  ): Promise<Recording>;
}

/**
 * Runs a speaking item's phases strictly in order: there is no pause, no replay and
 * no second take. Rejects if the signal aborts (the user left the item).
 */
export async function runSpeakingItem(
  phases: readonly Phase[],
  deps: RunnerDeps,
  onStatus: (status: RunStatus) => void,
  signal: AbortSignal,
): Promise<Recording> {
  let recording: Recording | null = null;
  for (const phase of phases) {
    signal.throwIfAborted();
    switch (phase.kind) {
      case 'countdown':
        await deps.countdown(phase.seconds, (secondsLeft) => onStatus({ phase: 'countdown', secondsLeft }), signal);
        break;
      case 'audio':
        if (phase.alongsideSeconds === undefined) {
          onStatus({ phase: 'audio' });
          await deps.playAudio(signal);
        } else {
          await Promise.all([
            deps.playAudio(signal),
            deps.countdown(phase.alongsideSeconds, (secondsLeft) => onStatus({ phase: 'audio', secondsLeft }), signal),
          ]);
        }
        break;
      case 'tone':
        onStatus({ phase: 'tone' });
        await deps.playTone(signal);
        break;
      case 'record': {
        const maxMs = phase.maxSeconds * 1000;
        onStatus({ phase: 'recording', elapsedMs: 0, maxMs });
        recording = await deps.record(phase, (elapsedMs) => onStatus({ phase: 'recording', elapsedMs, maxMs }), signal);
        break;
      }
    }
  }
  if (!recording) throw new Error('The plan has no recording phase');
  onStatus({ phase: 'completed', recording });
  return recording;
}
