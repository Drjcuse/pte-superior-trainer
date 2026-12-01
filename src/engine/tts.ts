import type { VOICES } from '../content/schemas.ts';
import { sentences } from '../scoring/tokens.ts';

export type VoiceSlot = (typeof VOICES)[number];
export interface Turn {
  voice: VoiceSlot;
  text: string;
}

/**
 * Fallback for items that have no pre-generated MP3 yet: the browser's own speech
 * synthesis. Quality varies by browser, and this is the one sound that cannot be
 * routed through Web Audio.
 */
export function ttsAvailable(): boolean {
  return 'speechSynthesis' in window;
}

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const ready = speechSynthesis.getVoices();
  if (ready.length > 0) return Promise.resolve(ready);
  // Voices load asynchronously; some browsers never fire the event, so stop waiting after 2 s.
  return new Promise((resolve) => {
    const finish = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
    window.setTimeout(finish, 2000);
  });
}

function chooseVoice(voices: SpeechSynthesisVoice[], slot: VoiceSlot): SpeechSynthesisVoice | undefined {
  const lang = slot.startsWith('uk') ? 'en-GB' : 'en-US';
  const english = voices.filter((voice) => voice.lang.startsWith('en'));
  const matching = english.filter((voice) => voice.lang.replace('_', '-') === lang);
  const pool = matching.length > 0 ? matching : english;
  // Gender is not exposed, so the two slots of an accent simply take different voices.
  return pool[slot.endsWith('female') ? 0 : Math.min(1, pool.length - 1)];
}

function speakOne(text: string, slot: VoiceSlot, speed: number, voices: SpeechSynthesisVoice[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = chooseVoice(voices, slot);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? 'en-GB';
    utterance.rate = speed;
    utterance.pitch = slot.endsWith('female') ? 1.1 : 0.85;
    const onAbort = () => {
      speechSynthesis.cancel();
      reject(signal.reason as Error);
    };
    utterance.addEventListener('end', () => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    });
    utterance.addEventListener('error', () => {
      signal.removeEventListener('abort', onAbort);
      if (signal.aborted) reject(signal.reason as Error);
      else resolve();
    });
    signal.addEventListener('abort', onAbort, { once: true });
    speechSynthesis.speak(utterance);
  });
}

/** Speaks the turns in order, one sentence per utterance (Chrome cuts long utterances short). */
export async function speak(turns: readonly Turn[], speed: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const voices = await loadVoices();
  for (const turn of turns) {
    for (const sentence of sentences(turn.text)) {
      signal.throwIfAborted();
      await speakOne(sentence, turn.voice, speed, voices, signal);
    }
  }
}
