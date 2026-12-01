import type { AppConfig } from '../config.ts';
import { findPauses, type LoudnessFrame } from '../scoring/fluency.ts';
import { playTone } from './audio.ts';
import type { Mic } from './mic.ts';
import { startRecording } from './recorder.ts';
import type { Recording, RunnerDeps, StopReason } from './runner.ts';
import { SilenceDetector } from './silence.ts';

export interface BrowserRun {
  deps: RunnerDeps;
  /** Drill only: end the current countdown now. */
  skipCountdown(): void;
  /** End the recording now (the user pressed Next). */
  finishRecording(): void;
}

/** Wires the speaking run to the real microphone, recorder and clock. */
export function createBrowserRun(
  mic: Mic,
  playAudio: (signal: AbortSignal) => Promise<void>,
  config: Pick<AppConfig, 'silence' | 'fluency'>,
): BrowserRun {
  const { silence } = config;
  const roomNoise: number[] = [];
  let skip: (() => void) | null = null;
  let finish: (() => void) | null = null;

  const deps: RunnerDeps = {
    countdown(seconds, onTick, signal) {
      return new Promise((resolve, reject) => {
        const endsAt = performance.now() + seconds * 1000;
        const stopListening = mic.onLoudness((rms) => roomNoise.push(rms));
        const done = (error?: Error) => {
          window.clearInterval(timer);
          stopListening();
          signal.removeEventListener('abort', onAbort);
          skip = null;
          if (error) reject(error);
          else resolve();
        };
        const onAbort = () => done(signal.reason as Error);
        const tick = () => {
          const left = Math.ceil((endsAt - performance.now()) / 1000);
          if (left <= 0) done();
          else onTick(left);
        };
        const timer = window.setInterval(tick, 100);
        signal.addEventListener('abort', onAbort, { once: true });
        skip = () => done();
        tick();
      });
    },
    playAudio,
    playTone: (signal) => playTone(signal),
    record(limits, onProgress, signal) {
      return new Promise<Recording>((resolve, reject) => {
        const cutoffMs = limits.silenceCutoffSeconds === null ? null : limits.silenceCutoffSeconds * 1000;
        const detector = new SilenceDetector(silence, cutoffMs);
        roomNoise.forEach((rms) => detector.calibrate(rms));
        const active = startRecording(mic.stream);
        const startedAt = performance.now();
        detector.start(startedAt);
        let ended = false;
        const frames: LoudnessFrame[] = [];

        const end = (stopReason: StopReason | null) => {
          if (ended) return;
          ended = true;
          stopListening();
          signal.removeEventListener('abort', onAbort);
          finish = null;
          const durationMs = performance.now() - startedAt;
          void active.stop().then((blob) => {
            const pauses = findPauses(frames, detector.threshold, config.fluency.pauseSeconds * 1000);
            if (stopReason) resolve({ blob, mimeType: active.mimeType, durationMs, stopReason, pauses });
            else reject(signal.reason as Error);
          });
        };
        const onAbort = () => end(null);
        const stopListening = mic.onLoudness((rms, now) => {
          const elapsedMs = now - startedAt;
          frames.push({ ms: elapsedMs, rms });
          onProgress(Math.min(elapsedMs, limits.maxSeconds * 1000));
          const event = detector.frame(rms, now);
          if (elapsedMs >= limits.maxSeconds * 1000) end('time-limit');
          else if (event === 'stop-no-speech') end('no-speech');
          else if (event === 'stop-silence') end('silence');
        });
        signal.addEventListener('abort', onAbort, { once: true });
        finish = () => end('finished-early');
      });
    },
  };

  return { deps, skipCountdown: () => skip?.(), finishRecording: () => finish?.() };
}
