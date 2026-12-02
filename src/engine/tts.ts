import { timeFactor } from '../lib/clock.ts';
import type { VOICES } from '../content/schemas.ts';
import { countWords, words } from '../lib/text.ts';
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
  return 'speechSynthesis' in globalThis;
}

/**
 * Chrome stops an utterance after about 14 seconds, so no utterance may run that long.
 * 25 words is about 10 seconds at a normal rate and still under 14 at the slowest (0.8).
 */
export const MAX_WORDS_PER_UTTERANCE = 25;

function splitLong(sentence: string): string[] {
  if (countWords(sentence) <= MAX_WORDS_PER_UTTERANCE) return [sentence];
  // Prefer to break at commas and semicolons; fall back to a plain word count.
  const clauses = sentence.split(/(?<=[,;:])\s+/);
  const pieces: string[] = [];
  let current = '';
  for (const clause of clauses.flatMap((c) => (countWords(c) > MAX_WORDS_PER_UTTERANCE ? byWordCount(c) : [c]))) {
    const joined = current ? `${current} ${clause}` : clause;
    if (countWords(joined) > MAX_WORDS_PER_UTTERANCE) {
      pieces.push(current);
      current = clause;
    } else current = joined;
  }
  pieces.push(current);
  return pieces;
}

function byWordCount(text: string): string[] {
  const all = words(text);
  const pieces: string[] = [];
  for (let i = 0; i < all.length; i += MAX_WORDS_PER_UTTERANCE) pieces.push(all.slice(i, i + MAX_WORDS_PER_UTTERANCE).join(' '));
  return pieces;
}

/** Cuts the turns into short utterances: one sentence each, long sentences split further. */
export function toUtterances(turns: readonly Turn[]): Turn[] {
  return turns.flatMap((turn) => sentences(turn.text).flatMap(splitLong).map((text) => ({ voice: turn.voice, text })));
}

export interface Voicing<V> {
  voice: V | undefined;
  pitch: number;
}

/**
 * Gives each voice slot used by an item its own browser voice, preferring the slot's
 * accent. Browsers do not say whether a voice is male or female, and some offer a
 * single English voice, so every slot also gets its own pitch: speakers stay
 * distinguishable even when they have to share a voice.
 */
export function assignVoices<V extends { lang: string }>(slots: readonly VoiceSlot[], available: readonly V[]): Map<VoiceSlot, Voicing<V>> {
  const english = available.filter((voice) => voice.lang.toLowerCase().startsWith('en'));
  const used = new Set<V>();
  const pitches = [1, 0.8, 1.2, 0.65];
  const assigned = new Map<VoiceSlot, Voicing<V>>();
  [...new Set(slots)].forEach((slot, index) => {
    const lang = slot.startsWith('uk') ? 'en-gb' : slot.startsWith('au') ? 'en-au' : 'en-us';
    const free = english.filter((voice) => !used.has(voice));
    const accent = (wanted: string) => free.find((v) => v.lang.toLowerCase().replace('_', '-') === wanted);
    // No Australian voice in this browser: a British one is the nearer accent.
    const voice = accent(lang) ?? (lang === 'en-au' ? accent('en-gb') : undefined) ?? free[0] ?? english[0];
    if (voice) used.add(voice);
    assigned.set(slot, { voice, pitch: pitches[index % pitches.length]! });
  });
  return assigned;
}

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const ready = speechSynthesis.getVoices();
  if (ready.length > 0) return Promise.resolve(ready);
  // Voices load asynchronously; some browsers never fire the event, so stop waiting after 2 s.
  return new Promise((resolve) => {
    const finish = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
    setTimeout(finish, 2000);
  });
}

function speakOne(text: string, voicing: Voicing<SpeechSynthesisVoice>, speed: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    if (voicing.voice) utterance.voice = voicing.voice;
    utterance.lang = voicing.voice?.lang ?? 'en-GB';
    // Tests compress time; browsers cap the rate at 10.
    utterance.rate = Math.min(10, speed * timeFactor);
    utterance.pitch = voicing.pitch;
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

/** Speaks the turns in order as short utterances, each speaker in a voice of their own. */
export async function speak(turns: readonly Turn[], speed: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const voicing = assignVoices(turns.map((turn) => turn.voice), await loadVoices());
  for (const utterance of toUtterances(turns)) {
    signal.throwIfAborted();
    await speakOne(utterance.text, voicing.get(utterance.voice)!, speed, signal);
  }
}
