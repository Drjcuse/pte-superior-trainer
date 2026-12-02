import { useEffect, useRef, useState } from 'react';
import { transcribe } from '../../asr/client.ts';
import type { Transcript } from '../../asr/protocol.ts';
import { createBrowserRun, type BrowserRun } from '../../engine/browserRunner.ts';
import { audioScript, playItemAudio } from '../../engine/itemAudio.ts';
import { openMic, type Mic } from '../../engine/mic.ts';
import { planSpeaking } from '../../engine/plan.ts';
import { runSpeakingItem, type Recording, type RunStatus } from '../../engine/runner.ts';
import { scoreSpeaking, type SpeakingItem as Item, type SpeakingOutcome } from '../../engine/score.ts';
import { countWords } from '../../lib/text.ts';
import { carriedPronunciation, type PronunciationSample } from '../../scoring/index.ts';
import { pronunciationHistory } from '../../storage/db.ts';
import { useConfig } from '../../settings.tsx';
import { itemSpec } from '../../spec/index.ts';
import { IosAudioNote } from '../IosAudioNote.tsx';
import { PlayRecording } from '../PlayRecording.tsx';
import { Result } from '../Result.tsx';
import styles from '../ui.module.css';
import { Visual } from '../Visual.tsx';

const INSTRUCTIONS: Record<Item['type'], string> = {
  'read-aloud': 'Look at the text below. When the microphone opens, read it aloud as naturally and clearly as you can.',
  'repeat-sentence': 'You will hear a sentence. Repeat it exactly as you hear it. You will hear it only once.',
  'describe-image': 'Look at the image below. When the microphone opens, describe in detail what it shows.',
  'retell-lecture': 'You will hear a lecture. After it ends, re-tell what you heard in your own words.',
  'answer-short-question': 'You will hear a question. Give a simple, short answer: often one or a few words is enough.',
  'summarize-group-discussion': 'You will hear three people in a discussion. When it ends, summarise the whole discussion.',
  'respond-to-situation': 'Listen to and read the situation, then respond as you would in real life.',
};

const STOP_REASONS: Record<Recording['stopReason'], string> = {
  'time-limit': 'The recording ran to the time limit.',
  silence: 'The recording ended because you were silent for 3 seconds.',
  'no-speech': 'The recording ended because no speech was detected within 3 seconds.',
  'finished-early': 'You ended the recording.',
};

function statusText(status: RunStatus | null): string {
  if (!status) return 'Getting the microphone ready';
  switch (status.phase) {
    case 'countdown':
      return `Beginning in ${status.secondsLeft} seconds`;
    case 'audio':
      return status.secondsLeft === undefined ? 'Playing' : `Playing. Beginning in ${status.secondsLeft} seconds`;
    case 'tone':
    case 'recording':
      return 'Recording';
    case 'completed':
      return 'Completed';
  }
}

type Recognition =
  | { kind: 'working'; percent: number | null }
  | { kind: 'done'; transcript: Transcript }
  | { kind: 'failed'; message: string };

/** What the mock runner can do to a recorded item: end it (Next). */
export interface SpeakingHandle {
  /**
   * Ends the item. During the recording this stops it and resolves with the answer;
   * after it, resolves with the answer; before the recording began, resolves with null.
   */
  finish(): Promise<Recording | null>;
}

interface Props {
  item: Item;
  /** Called once when the recording ends. */
  onRecorded?(recording: Recording): void;
  /** Called when the answer has been transcribed and scored, and again if the learner corrects a check. */
  onScored?(outcome: SpeakingOutcome, transcript: Transcript): void;
  /** Mock exam: no skipping, no playback, no transcript or score until the results. */
  exam?: { register(handle: SpeakingHandle | null): void };
}

/**
 * A recorded item. The phases run on their own, in order, exactly once: there is no
 * pause, no replay and no second take within an attempt.
 */
export function SpeakingItem({ item, onRecorded, onScored, exam }: Props) {
  const config = useConfig();
  const [mic, setMic] = useState<Mic | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [micRequest, setMicRequest] = useState(0);
  const [status, setStatus] = useState<RunStatus | null>(null);
  const [recognition, setRecognition] = useState<Recognition | null>(null);
  const [corrections, setCorrections] = useState<Record<string, boolean>>({});
  const [history, setHistory] = useState<PronunciationSample[]>([]);
  const run = useRef<BrowserRun | null>(null);
  const completion = useRef<Promise<Recording | null>>(Promise.resolve(null));
  const statusRef = useRef<RunStatus | null>(null);
  useEffect(() => {
    statusRef.current = status;
  });
  useEffect(() => {
    if (!exam) return;
    exam.register({
      finish() {
        const current = statusRef.current;
        if (current?.phase === 'completed') return Promise.resolve(current.recording);
        if (current?.phase === 'recording') {
          run.current?.finishRecording();
          return completion.current;
        }
        return Promise.resolve(null);
      },
    });
    return () => exam.register(null);
  }, [exam]);
  const callbacks = useRef({ onRecorded, onScored });
  useEffect(() => {
    callbacks.current = { onRecorded, onScored };
  });

  useEffect(() => {
    let current = true;
    pronunciationHistory().then(
      (samples) => current && setHistory(samples),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [item]);

  useEffect(() => {
    let current = true;
    openMic().then(
      (opened) => current && setMic(opened),
      () => current && setMicError('The microphone is not available. Allow microphone access for this site, then try again.'),
    );
    return () => {
      current = false;
    };
  }, [micRequest]);

  useEffect(() => {
    if (!mic) return;
    const controller = new AbortController();
    const words = item.type === 'read-aloud' ? countWords(item.text) : 0;
    const phases = planSpeaking(itemSpec(item.type), { words, hasAudio: audioScript(item) !== null }, config);
    const browserRun = createBrowserRun(mic, (signal) => playItemAudio(item, signal), config);
    run.current = browserRun;

    const recording = runSpeakingItem(phases, browserRun.deps, setStatus, controller.signal);
    completion.current = recording.catch(() => null);
    (async () => {
      const recorded = await recording;
      callbacks.current.onRecorded?.(recorded);
      if (exam) return;
      setRecognition({ kind: 'working', percent: null });
      try {
        const transcript = await transcribe(recorded.blob, config.asrModel, (percent) => {
          if (!controller.signal.aborted) setRecognition({ kind: 'working', percent });
        });
        if (!controller.signal.aborted) setRecognition({ kind: 'done', transcript });
      } catch (error) {
        if (!controller.signal.aborted) setRecognition({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
      }
    })().catch((error: unknown) => {
      if (!controller.signal.aborted) setMicError(error instanceof Error ? error.message : String(error));
    });
    return () => controller.abort(new DOMException('Left the item', 'AbortError'));
  }, [mic, item, config, exam]);

  const recording = status?.phase === 'completed' ? status.recording : null;
  const transcript = recognition?.kind === 'done' ? recognition.transcript : null;
  const carried = carriedPronunciation(history, config.carriedPronunciationWindow);
  const outcome = recording && transcript ? scoreSpeaking(item, transcript, recording.pauses, config, corrections, carried) : null;

  // Report the score when it first exists and whenever a hand correction changes it.
  const reported = useRef<number | null>(null);
  useEffect(() => {
    if (outcome && transcript && reported.current !== outcome.score) {
      reported.current = outcome.score;
      callbacks.current.onScored?.(outcome, transcript);
    }
  });

  const progress = status?.phase === 'recording' ? status.elapsedMs / status.maxMs : recording ? 1 : 0;

  return (
    <div>
      <p className={styles.instructions}>{INSTRUCTIONS[item.type]}</p>
      {'audio' in item && <IosAudioNote itemId={item.id} />}
      {item.type === 'read-aloud' && <p className={styles.passage}>{item.text}</p>}
      {item.type === 'respond-to-situation' && <p className={styles.passage}>{item.audio.text}</p>}
      {'image' in item && item.image && <Visual image={item.image} />}

      {micError ? (
        <div className={styles.statusBox} role="alert">
          <span>{micError}</span>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              setMicError(null);
              setMicRequest((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className={styles.statusBox}>
          <strong>Recorded answer</strong>
          <span role="status">Current status: {statusText(status)}</span>
          <progress className={styles.progress} value={progress} max={1} aria-label="Recording progress" />
          {!exam && status?.phase === 'countdown' && (
            <button type="button" className={styles.secondary} onClick={() => run.current?.skipCountdown()}>
              Skip the wait
            </button>
          )}
          {!exam && status?.phase === 'recording' && (
            <button type="button" className={styles.secondary} onClick={() => run.current?.finishRecording()}>
              Finish recording
            </button>
          )}
        </div>
      )}

      {recording && !exam && (
        <section aria-label="Your answer">
          <p>
            {STOP_REASONS[recording.stopReason]} Length: {(recording.durationMs / 1000).toFixed(1)} s.
          </p>
          <PlayRecording load={() => Promise.resolve(recording.blob)} />

          {recognition?.kind === 'working' && (
            <p role="status">
              {recognition.percent === null || recognition.percent >= 100
                ? 'Transcribing your answer…'
                : `Downloading the speech recogniser (first use only): ${recognition.percent}%`}
            </p>
          )}
          {recognition?.kind === 'failed' && (
            <p role="alert">Your recording is saved, but it could not be transcribed, so it is not scored. ({recognition.message})</p>
          )}
          {transcript && outcome && (
            <>
              <h3>What the recogniser heard</h3>
              <p className={styles.passage}>{transcript.text || '(nothing)'}</p>
              <Result outcome={outcome} />
              {outcome.fluency && outcome.fluency.wordsPerMinute > 0 && (
                <p className={styles.muted}>Pace: {outcome.fluency.wordsPerMinute} words per minute.</p>
              )}
              {outcome.checks.length > 0 && (
                <fieldset className={styles.group}>
                  <legend>Content checklist</legend>
                  <p className={styles.muted}>The recogniser can mishear. Tick anything you did say, or untick anything you did not.</p>
                  {outcome.checks.map((check) => (
                    <label key={check.id} className={styles.setting}>
                      <input type="checkbox" checked={check.met} onChange={(event) => setCorrections((c) => ({ ...c, [check.id]: event.target.checked }))} />
                      <span>{check.label}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}

          <details>
            <summary>{item.type === 'answer-short-question' ? 'Question and answer' : 'Transcript and model answer'}</summary>
            {'audio' in item && 'turns' in item.audio && (
              <ul>
                {item.audio.turns.map((turn) => (
                  <li key={turn.text}>
                    <strong>{turn.speaker}:</strong> {turn.text}
                  </li>
                ))}
              </ul>
            )}
            {'audio' in item && 'text' in item.audio && <p className={styles.passage}>{item.audio.text}</p>}
            {'acceptedAnswers' in item && <p>Accepted: {item.acceptedAnswers.join(', ')}</p>}
            {'modelAnswer' in item && <p className={styles.passage}>{item.modelAnswer}</p>}
          </details>
        </section>
      )}
    </div>
  );
}
