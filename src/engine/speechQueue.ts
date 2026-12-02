import { transcribe } from '../asr/client.ts';
import type { Transcript } from '../asr/protocol.ts';
import type { AppConfig } from '../config.ts';
import { spokenText } from '../content/markup.ts';
import { loadItem } from '../content/load.ts';
import type { ContentTypeId } from '../content/schemas.ts';
import { testFlag } from '../lib/testFlags.ts';
import { carriedPronunciation } from '../scoring/index.ts';
import { attemptsOfRun, getAttempt, getRecording, pronunciationHistory, updateAttempt } from '../storage/db.ts';
import { scoreSpeaking, type SpeakingItem } from './score.ts';
import { traitScores } from './traits.ts';

/**
 * Mock answers are recorded during the test and transcribed afterwards (from Part 2 on,
 * so the recogniser never competes with the microphone). Every recorded, unscored
 * attempt of a run is picked up again after a reload, from the audio saved with it.
 */

const SPEAKING_TYPES = new Set<string>([
  'read-aloud',
  'repeat-sentence',
  'describe-image',
  'retell-lecture',
  'answer-short-question',
  'summarize-group-discussion',
  'respond-to-situation',
]);

/** Test-only ("fake-asr"): an instant transcript, the reference text where there is one. */
function fakeTranscript(item: SpeakingItem): Transcript {
  const text =
    item.type === 'read-aloud'
      ? item.text
      : item.type === 'repeat-sentence'
        ? spokenText(item.audio.text)
        : item.type === 'answer-short-question'
          ? (item.acceptedAnswers[0] ?? '')
          : item.modelAnswer;
  const words = text.split(/\s+/).filter(Boolean).map((word, i) => ({ text: word, start: i * 0.4, end: i * 0.4 + 0.35 }));
  return { text, words };
}

type QueueConfig = AppConfig;

const inFlight = new Map<number, Promise<void>>();

/** Transcribes and scores one spoken attempt. A failure is saved as the reason it has no score. */
export function scoreSpokenAttempt(attemptId: number, config: QueueConfig): Promise<void> {
  const running = inFlight.get(attemptId);
  if (running) return running;
  const job = (async () => {
    const attempt = await getAttempt(attemptId);
    if (!attempt || attempt.score !== null || attempt.unscoredReason || !SPEAKING_TYPES.has(attempt.type)) return;
    try {
      const item = (await loadItem(attempt.type as ContentTypeId, attempt.itemId)) as SpeakingItem | undefined;
      if (!item) throw new Error(`Item ${attempt.itemId} is no longer in the bank`);
      let transcript: Transcript;
      if (testFlag('fake-asr')) transcript = fakeTranscript(item);
      else {
        const recording = await getRecording(attemptId);
        if (!recording) throw new Error('The recording was not saved');
        transcript = await transcribe(recording.blob, config.asrModel, () => undefined);
      }
      const carried = carriedPronunciation(await pronunciationHistory(), config.carriedPronunciationWindow);
      const outcome = scoreSpeaking(item, transcript, attempt.pauses ?? [], config, {}, carried);
      await updateAttempt(attemptId, { score: outcome.score, max: outcome.max, traits: traitScores(outcome), transcript: transcript.text });
    } catch (error) {
      await updateAttempt(attemptId, { unscoredReason: error instanceof Error ? error.message : String(error) });
    }
  })().finally(() => inFlight.delete(attemptId));
  inFlight.set(attemptId, job);
  return job;
}

/** Recorded answers in a run that still need a score. */
export async function pendingSpeech(runId: number): Promise<number[]> {
  return (await attemptsOfRun(runId)).flatMap((attempt) =>
    attempt.hasRecording && attempt.score === null && !attempt.unscoredReason && SPEAKING_TYPES.has(attempt.type) && attempt.id !== undefined ? [attempt.id] : [],
  );
}

/** Scores every pending recorded answer of a run, one at a time (the recogniser is single-threaded). */
export async function scorePendingSpeech(runId: number, config: QueueConfig, onProgress?: (left: number) => void): Promise<void> {
  const pending = await pendingSpeech(runId);
  for (const [index, id] of pending.entries()) {
    onProgress?.(pending.length - index);
    await scoreSpokenAttempt(id, config);
  }
  onProgress?.(0);
}
