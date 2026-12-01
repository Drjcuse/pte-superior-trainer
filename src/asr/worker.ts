/// <reference lib="webworker" />
// Speech recognition runs here, off the main thread, so the exam timers never stall.
import { pipeline } from '@huggingface/transformers';
import type { AppConfig } from '../config.ts';
import { MODEL_IDS, type Transcript, type TranscribeRequest, type WorkerMessage } from './protocol.ts';

type Device = 'webgpu' | 'wasm';
interface Chunk {
  text: string;
  timestamp: [number, number | null];
}
type Recogniser = (audio: Float32Array, options: Record<string, unknown>) => Promise<{ text: string; chunks?: Chunk[] }>;

let loaded: { model: AppConfig['asrModel']; device: Device; run: Recogniser } | null = null;

const post = (message: WorkerMessage) => self.postMessage(message);

async function load(model: AppConfig['asrModel'], device: Device, id: number): Promise<Recogniser> {
  const totals = new Map<string, { loaded: number; total: number }>();
  const started = performance.now();
  const run = await pipeline('automatic-speech-recognition', MODEL_IDS[model], {
    device,
    // WebGPU runs full-precision encoders well; WASM needs the small 8-bit files.
    dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
    progress_callback: (event: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (event.status !== 'progress' || !event.file || !event.total) return;
      totals.set(event.file, { loaded: event.loaded ?? 0, total: event.total });
      const all = [...totals.values()];
      const percent = (100 * all.reduce((n, f) => n + f.loaded, 0)) / all.reduce((n, f) => n + f.total, 0);
      post({ id, kind: 'loading', percent: Math.round(percent) });
    },
  });
  post({ id, kind: 'loaded', device, modelId: MODEL_IDS[model], loadMs: Math.round(performance.now() - started) });
  return run as unknown as Recogniser;
}

async function recognise(request: TranscribeRequest, device: Device): Promise<Transcript> {
  if (loaded?.model !== request.model || loaded.device !== device) {
    loaded = { model: request.model, device, run: await load(request.model, device, request.id) };
  }
  const output = await loaded.run(request.audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 });
  const words = (output.chunks ?? []).map((chunk) => ({
    text: chunk.text,
    start: chunk.timestamp[0],
    end: chunk.timestamp[1] ?? chunk.timestamp[0],
  }));
  return { text: output.text.trim(), words };
}

/** WebGPU only counts if the browser can actually hand over a graphics adapter. */
async function preferredDevice(): Promise<Device> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return gpu && (await gpu.requestAdapter()) ? 'webgpu' : 'wasm';
  } catch {
    return 'wasm';
  }
}

self.addEventListener('message', (event: MessageEvent<TranscribeRequest>) => {
  const request = event.data;
  (async () => {
    const device = loaded?.device ?? (await preferredDevice());
    try {
      post({ id: request.id, kind: 'result', transcript: await recognise(request, device), device });
    } catch (error) {
      // A browser can offer WebGPU and still fail to run the model: fall back once.
      if (device === 'wasm') throw error;
      loaded = null;
      post({ id: request.id, kind: 'result', transcript: await recognise(request, 'wasm'), device: 'wasm' });
    }
  })().catch((error: unknown) => post({ id: request.id, kind: 'error', message: error instanceof Error ? error.message : String(error) }));
});
