import { useEffect, useRef, useState } from 'react';
import type { ContentItem } from '../../content/schemas.ts';
import { createBrowserRun, type BrowserRun } from '../../engine/browserRunner.ts';
import { audioScript, playItemAudio } from '../../engine/itemAudio.ts';
import { openMic, type Mic } from '../../engine/mic.ts';
import { planSpeaking } from '../../engine/plan.ts';
import { runSpeakingItem, type Recording, type RunStatus } from '../../engine/runner.ts';
import { countWords } from '../../lib/text.ts';
import { useConfig } from '../../settings.tsx';
import { itemSpec } from '../../spec/index.ts';
import { IosAudioNote } from '../IosAudioNote.tsx';
import { PlayRecording } from '../PlayRecording.tsx';
import styles from '../ui.module.css';

export type SpeakingContent = ContentItem<
  'read-aloud' | 'repeat-sentence' | 'retell-lecture' | 'answer-short-question' | 'summarize-group-discussion' | 'respond-to-situation'
>;

const INSTRUCTIONS: Record<SpeakingContent['type'], string> = {
  'read-aloud': 'Look at the text below. When the microphone opens, read it aloud as naturally and clearly as you can.',
  'repeat-sentence': 'You will hear a sentence. Repeat it exactly as you hear it. You will hear it only once.',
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

interface Props {
  item: SpeakingContent;
  onDone(recording: Recording): void;
}

/**
 * A recorded item. The phases run on their own, in order, exactly once: there is no
 * pause, no replay and no second take within an attempt.
 */
export function SpeakingItem({ item, onDone }: Props) {
  const config = useConfig();
  const [mic, setMic] = useState<Mic | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [micRequest, setMicRequest] = useState(0);
  const [status, setStatus] = useState<RunStatus | null>(null);
  const run = useRef<BrowserRun | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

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
    const script = audioScript(item);
    const words = item.type === 'read-aloud' ? countWords(item.text) : 0;
    const phases = planSpeaking(itemSpec(item.type), { words, hasAudio: script !== null }, config);
    const browserRun = createBrowserRun(mic, (signal) => playItemAudio(item, signal), config.silence);
    run.current = browserRun;
    runSpeakingItem(phases, browserRun.deps, setStatus, controller.signal).then(
      (recording) => onDoneRef.current(recording),
      (error: unknown) => {
        if (!controller.signal.aborted) setMicError(error instanceof Error ? error.message : String(error));
      },
    );
    return () => controller.abort(new DOMException('Left the item', 'AbortError'));
  }, [mic, item, config]);

  const recording = status?.phase === 'completed' ? status.recording : null;
  const progress = status?.phase === 'recording' ? status.elapsedMs / status.maxMs : recording ? 1 : 0;

  return (
    <div>
      <p className={styles.instructions}>{INSTRUCTIONS[item.type]}</p>
      {'audio' in item && <IosAudioNote itemId={item.id} />}
      {item.type === 'read-aloud' && <p className={styles.passage}>{item.text}</p>}
      {item.type === 'respond-to-situation' && <p className={styles.passage}>{item.audio.text}</p>}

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
          {status?.phase === 'countdown' && (
            <button type="button" className={styles.secondary} onClick={() => run.current?.skipCountdown()}>
              Skip the wait
            </button>
          )}
          {status?.phase === 'recording' && (
            <button type="button" className={styles.secondary} onClick={() => run.current?.finishRecording()}>
              Finish recording
            </button>
          )}
        </div>
      )}

      {recording && (
        <section className={styles.result} aria-label="Result">
          <p>
            {STOP_REASONS[recording.stopReason]} Length: {(recording.durationMs / 1000).toFixed(1)} s.
          </p>
          <PlayRecording load={() => Promise.resolve(recording.blob)} />
          <p className={styles.muted}>Your recording is saved. Transcription and scoring of spoken answers are not built yet.</p>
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
