import { now } from '../lib/clock.ts';
import { audioContext } from './audio.ts';

export interface Mic {
  stream: MediaStream;
  /** Calls back about 20 times a second with the input loudness (RMS, 0-1). Returns an unsubscribe. */
  onLoudness(listener: (rms: number, nowMs: number) => void): () => void;
}

const FRAME_MS = 50;
let mic: Promise<Mic> | null = null;

/** Asks for the microphone once and keeps it open for the session. */
export function openMic(): Promise<Mic> {
  mic ??= connect().catch((error: unknown) => {
    mic = null;
    throw error;
  });
  return mic;
}

async function connect(): Promise<Mic> {
  // Automatic gain would move the noise floor the silence detector calibrates against.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: true },
  });
  const analyser = audioContext().createAnalyser();
  analyser.fftSize = 2048;
  audioContext().createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  return {
    stream,
    onLoudness(listener) {
      const timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sumOfSquares = 0;
        for (const sample of samples) sumOfSquares += sample * sample;
        listener(Math.sqrt(sumOfSquares / samples.length), now());
      }, FRAME_MS);
      return () => window.clearInterval(timer);
    },
  };
}
