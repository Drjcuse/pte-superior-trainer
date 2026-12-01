import type { AppConfig } from '../config.ts';
import type { TimedWord } from '../scoring/fluency.ts';

/**
 * Whisper exports with word-level timestamps (verified against the Hugging Face hub
 * and transformers.js 4.3: `return_timestamps: 'word'` yields one chunk per word).
 */
export const MODEL_IDS: Record<AppConfig['asrModel'], string> = {
  'base.en': 'onnx-community/whisper-base.en_timestamped',
  'tiny.en': 'onnx-community/whisper-tiny.en_timestamped',
};

export interface Transcript {
  text: string;
  words: TimedWord[];
}

export interface TranscribeRequest {
  id: number;
  model: AppConfig['asrModel'];
  /** Mono audio at 16 kHz. */
  audio: Float32Array;
}

/** Which recogniser actually ran, for the Settings diagnostics line. */
export interface AsrDiagnostics {
  device: 'webgpu' | 'wasm';
  modelId: string;
  /** Time to load the model, including any download. */
  loadMs: number;
}

export type WorkerMessage =
  | { id: number; kind: 'loading'; percent: number }
  | ({ id: number; kind: 'loaded' } & AsrDiagnostics)
  | { id: number; kind: 'result'; transcript: Transcript; device: 'webgpu' | 'wasm' }
  | { id: number; kind: 'error'; message: string };
