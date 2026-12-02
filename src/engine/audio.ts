import { timeFactor } from '../lib/clock.ts';

/**
 * All sound goes through one Web Audio context: prompt audio, tones and playback of
 * recordings. (An <audio> element can leave speech capture hanging on iOS.)
 */
let context: AudioContext | null = null;

export function audioContext(): AudioContext {
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  return context;
}

/** Browsers only start audio after a user gesture, so wake the context on the first one. */
export function unlockAudioOnFirstGesture(): void {
  const unlock = () => {
    audioContext();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

function playNode(node: AudioScheduledSourceNode, signal: AbortSignal, stopAfterSeconds?: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      node.stop();
      reject(signal.reason as Error);
    };
    node.addEventListener('ended', () => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    });
    signal.addEventListener('abort', onAbort, { once: true });
    node.start();
    if (stopAfterSeconds !== undefined) node.stop(audioContext().currentTime + stopAfterSeconds);
  });
}

export function decodeAudio(data: ArrayBuffer): Promise<AudioBuffer> {
  return audioContext().decodeAudioData(data);
}

export function playBuffer(buffer: AudioBuffer, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const source = audioContext().createBufferSource();
  source.buffer = buffer;
  // Tests compress time: prompts play faster too (always 1 in normal use).
  source.playbackRate.value = timeFactor;
  source.connect(audioContext().destination);
  return playNode(source, signal);
}

/** A short beep: the microphone-open tone, and the beep that hides the missing word. */
export function playTone(signal: AbortSignal, seconds = 0.3, frequency = 880): Promise<void> {
  signal.throwIfAborted();
  const ctx = audioContext();
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.value = 0.2;
  oscillator.connect(gain).connect(ctx.destination);
  return playNode(oscillator, signal, seconds / timeFactor);
}
