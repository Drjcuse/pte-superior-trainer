import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContentItem } from '../content/schemas.ts';
import { countWords } from '../lib/text.ts';
import { assignVoices, MAX_WORDS_PER_UTTERANCE, speak, toUtterances, type Turn } from './tts.ts';

const seed = <T>(type: string) => JSON.parse(readFileSync(`content/${type}/seed.json`, 'utf8')) as T[];
const lecture = seed<ContentItem<'retell-lecture'>>('retell-lecture')[0]!;
const discussion = seed<ContentItem<'summarize-group-discussion'>>('summarize-group-discussion')[0]!;

/** Words per second at the slowest allowed speed (0.8): the worst case for utterance length. */
const SLOWEST_WORDS_PER_SECOND = 2.5 * 0.8;

interface Spoken {
  text: string;
  voice: unknown;
  pitch: number;
  rate: number;
}

/** A stand-in for the browser's speech synthesis that records what it is asked to say. */
function stubSynth(voices: { name: string; lang: string }[]) {
  const spoken: Spoken[] = [];
  class Utterance extends EventTarget {
    text: string;
    voice: unknown = null;
    lang = '';
    rate = 1;
    pitch = 1;
    constructor(text: string) {
      super();
      this.text = text;
    }
  }
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => voices,
    cancel: () => {},
    addEventListener: () => {},
    speak: (utterance: Utterance) => {
      spoken.push({ text: utterance.text, voice: utterance.voice, pitch: utterance.pitch, rate: utterance.rate });
      queueMicrotask(() => utterance.dispatchEvent(new Event('end')));
    },
  });
  return spoken;
}

afterEach(() => vi.unstubAllGlobals());

describe('speech synthesis fallback', () => {
  it('speaks a 90-second lecture as one short utterance per sentence, in order', async () => {
    const spoken = stubSynth([{ name: 'A', lang: 'en-GB' }]);
    const text = lecture.audio.text;
    expect(countWords(text) / 2.5).toBeGreaterThan(70);

    await speak([{ voice: lecture.audio.voice, text }], lecture.audio.speed, new AbortController().signal);

    expect(spoken.length).toBeGreaterThan(8);
    expect(spoken.map((u) => u.text).join(' ')).toBe(text);
    for (const utterance of spoken) {
      expect(countWords(utterance.text) / SLOWEST_WORDS_PER_SECOND).toBeLessThan(14);
      expect(utterance.text).toMatch(/[.?!,;:]$/);
    }
  });

  it('splits a sentence that would run past the cut-off, at commas where it can', () => {
    const clause = (n: number, end: string) => `${Array.from({ length: n }, (_, i) => `w${i}`).join(' ')}${end}`;
    const long = `${clause(20, ',')} ${clause(20, ',')} ${clause(4, '.')}`;
    const pieces = toUtterances([{ voice: 'uk-male', text: `Short one. ${long}` }]).map((u) => u.text);
    expect(pieces).toEqual(['Short one.', clause(20, ','), `${clause(20, ',')} ${clause(4, '.')}`]);

    const noCommas = toUtterances([{ voice: 'uk-male', text: clause(60, '.') }]);
    expect(noCommas.map((u) => countWords(u.text))).toEqual([25, 25, 10]);
    expect(Math.max(...noCommas.map((u) => countWords(u.text)))).toBeLessThanOrEqual(MAX_WORDS_PER_UTTERANCE);
  });

  it('gives each speaker in a group discussion a different voice', async () => {
    const voices = [
      { name: 'GB 1', lang: 'en-GB' },
      { name: 'GB 2', lang: 'en-GB' },
      { name: 'US 1', lang: 'en-US' },
      { name: 'FR', lang: 'fr-FR' },
    ];
    const spoken = stubSynth(voices);
    const turns: Turn[] = discussion.audio.turns.map(({ voice, text }) => ({ voice, text }));
    await speak(turns, 1, new AbortController().signal);

    const utterances = toUtterances(turns);
    expect(spoken).toHaveLength(utterances.length);
    const voiceBySlot = new Map(utterances.map((u, i) => [u.voice, spoken[i]!.voice]));
    expect(voiceBySlot.size).toBe(3);
    expect(new Set(voiceBySlot.values()).size).toBe(3);
    expect(voiceBySlot.get('uk-female')).toBe(voices[0]);
    expect(voiceBySlot.get('uk-male')).toBe(voices[1]);
    expect(voiceBySlot.get('us-female')).toBe(voices[2]);
    // The same speaker keeps the same voice for every turn.
    utterances.forEach((u, i) => expect(spoken[i]!.voice).toBe(voiceBySlot.get(u.voice)));
  });

  it('keeps speakers apart by pitch when the browser has too few voices', () => {
    const one = assignVoices(['uk-female', 'uk-male', 'us-female'], [{ lang: 'en-US' }]);
    expect(new Set([...one.values()].map((v) => v.pitch)).size).toBe(3);
    expect([...one.values()].every((v) => v.voice !== undefined)).toBe(true);

    const none = assignVoices(['uk-female', 'uk-male'], [{ lang: 'de-DE' }]);
    expect([...none.values()].map((v) => v.voice)).toEqual([undefined, undefined]);
    expect(new Set([...none.values()].map((v) => v.pitch)).size).toBe(2);
  });

  it('prefers a voice with the right accent and never reuses one while others are free', () => {
    const voices = [{ lang: 'en-US' }, { lang: 'en_GB' }, { lang: 'en-AU' }];
    const assigned = assignVoices(['uk-male', 'us-male', 'uk-female'], voices);
    expect(assigned.get('uk-male')?.voice).toBe(voices[1]);
    expect(assigned.get('us-male')?.voice).toBe(voices[0]);
    expect(assigned.get('uk-female')?.voice).toBe(voices[2]);
  });

  it('gives the Australian slot an en-AU voice, or a British one when there is none', () => {
    const voices = [{ lang: 'en-US' }, { lang: 'en-GB' }, { lang: 'en-AU' }];
    expect(assignVoices(['au-male'], voices).get('au-male')?.voice).toBe(voices[2]);
    expect(assignVoices(['au-male'], voices.slice(0, 2)).get('au-male')?.voice).toBe(voices[1]);
    expect(assignVoices(['au-male'], voices.slice(0, 1)).get('au-male')?.voice).toBe(voices[0]);
  });

  it('stops when the user leaves the item', async () => {
    const spoken = stubSynth([{ name: 'A', lang: 'en-GB' }]);
    const controller = new AbortController();
    controller.abort(new Error('left'));
    await expect(speak([{ voice: 'uk-male', text: 'One. Two.' }], 1, controller.signal)).rejects.toThrow('left');
    expect(spoken).toHaveLength(0);
  });
});
