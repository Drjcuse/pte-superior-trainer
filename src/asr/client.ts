import type { AppConfig } from '../config.ts';
import { decodeAudio } from '../engine/audio.ts';
import type { AsrDiagnostics, Transcript, TranscribeRequest, WorkerMessage } from './protocol.ts';

const SAMPLE_RATE = 16000;

/** Whisper wants mono audio at 16 kHz, whatever the recorder produced. */
async function toMono16k(blob: Blob): Promise<Float32Array> {
  const decoded = await decodeAudio(await blob.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE)), SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

let diagnostics: AsrDiagnostics | null = null;
const listeners = new Set<() => void>();

/** The recogniser loaded in this session (null until the first transcription). */
export function asrDiagnostics(): AsrDiagnostics | null {
  return diagnostics;
}

export function onAsrDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let worker: Worker | null = null;
let nextId = 1;

/**
 * Transcribes a recording with word timestamps, in a worker. The model downloads on
 * first use (about 40 MB for tiny, 80 MB for base) and the browser keeps it cached.
 */
export async function transcribe(blob: Blob, model: AppConfig['asrModel'], onLoading: (percent: number) => void): Promise<Transcript> {
  const audio = await toMono16k(blob);
  worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const activeWorker = worker;
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.id !== id) return;
      if (message.kind === 'loading') return onLoading(message.percent);
      if (message.kind === 'loaded') {
        diagnostics = { device: message.device, modelId: message.modelId, loadMs: message.loadMs };
        return listeners.forEach((listener) => listener());
      }
      activeWorker.removeEventListener('message', onMessage);
      if (message.kind === 'result') resolve(message.transcript);
      else reject(new Error(message.message));
    };
    activeWorker.addEventListener('message', onMessage);
    activeWorker.postMessage({ id, model, audio } satisfies TranscribeRequest, [audio.buffer]);
  });
}
