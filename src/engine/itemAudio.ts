import { spokenText } from '../content/markup.ts';
import type { ContentItem } from '../content/schemas.ts';
import { decodeAudio, playBuffer, playTone } from './audio.ts';
import { speak, ttsAvailable, type Turn } from './tts.ts';

/** What the item's audio says, or null for an item without audio. */
export function audioScript(item: ContentItem): { speed: number; turns: Turn[] } | null {
  if (!('audio' in item)) return null;
  const { audio } = item;
  if ('turns' in audio) return { speed: audio.speed, turns: audio.turns.map(({ voice, text }) => ({ voice, text })) };
  return { speed: audio.speed, turns: [{ voice: audio.voice, text: spokenText(audio.text) }] };
}

/** public/audio/manifest.json, written by scripts/generate-audio.py. */
interface AudioManifest {
  items: Record<string, { file: string; seconds: number }>;
}

/** id -> path of the pre-generated MP3, relative to the app root. Empty when there is no manifest. */
let manifest: Promise<Record<string, string>> | null = null;

function loadManifest(): Promise<Record<string, string>> {
  manifest ??= fetch(`${import.meta.env.BASE_URL}audio/manifest.json`)
    .then((response) => (response.ok ? (response.json() as Promise<AudioManifest>) : ({ items: {} } as AudioManifest)))
    .then((data) => Object.fromEntries(Object.entries(data.items).map(([id, entry]) => [id, entry.file])))
    .catch(() => ({}));
  return manifest;
}

/** True when the item has a pre-generated MP3 (so it does not depend on speech synthesis). */
export async function hasAudioFile(itemId: string): Promise<boolean> {
  return itemId in (await loadManifest());
}

/**
 * Plays an item's prompt once: the pre-generated MP3 through Web Audio when there is
 * one, otherwise live speech synthesis. Select Missing Word ends with the beep.
 */
export async function playItemAudio(item: ContentItem, signal: AbortSignal): Promise<void> {
  const script = audioScript(item);
  if (!script) return;
  const path = (await loadManifest())[item.id];
  if (path) {
    const response = await fetch(`${import.meta.env.BASE_URL}${path}`, { signal });
    await playBuffer(await decodeAudio(await response.arrayBuffer()), signal);
  } else if (ttsAvailable()) {
    await speak(script.turns, script.speed, signal);
  } else {
    throw new Error('No audio file for this item and this browser has no speech synthesis.');
  }
  if (item.type === 'select-missing-word') await playTone(signal, 0.6, 1000);
}
