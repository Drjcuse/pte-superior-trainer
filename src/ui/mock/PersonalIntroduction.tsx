import { useEffect, useRef, useState } from 'react';
import { createBrowserRun, type BrowserRun } from '../../engine/browserRunner.ts';
import { openMic } from '../../engine/mic.ts';
import { planSpeaking } from '../../engine/plan.ts';
import { runSpeakingItem, type Recording, type RunStatus } from '../../engine/runner.ts';
import { useConfig } from '../../settings.tsx';
import { itemSpec } from '../../spec/index.ts';
import type { SpeakingHandle } from '../items/SpeakingItem.tsx';
import styles from '../ui.module.css';

const PROMPT =
  'Read the prompt below. In 25 seconds, you must reply in your own words, as naturally and clearly as possible. You have 30 seconds to record your response. Your response will be sent together with your score report to the institutions selected by you.';

function statusText(status: RunStatus | null): string {
  if (!status) return 'Getting the microphone ready';
  if (status.phase === 'countdown') return `Beginning in ${status.secondsLeft} seconds`;
  return status.phase === 'completed' ? 'Completed' : 'Recording';
}

/**
 * The unscored Personal Introduction. It runs like any recorded item, but the answer is
 * neither scored nor kept: it only rehearses the start of the test.
 */
export function PersonalIntroduction({ register }: { register(handle: SpeakingHandle | null): void }) {
  const config = useConfig();
  const [status, setStatus] = useState<RunStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useRef<BrowserRun | null>(null);
  const completion = useRef<Promise<Recording | null>>(Promise.resolve(null));
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  });

  useEffect(() => {
    register({
      finish() {
        const current = statusRef.current;
        if (current?.phase === 'recording') {
          run.current?.finishRecording();
          return completion.current;
        }
        return Promise.resolve(current?.phase === 'completed' ? current.recording : null);
      },
    });
    return () => register(null);
  }, [register]);

  useEffect(() => {
    const controller = new AbortController();
    void openMic()
      .then((mic) => {
        const phases = planSpeaking(itemSpec('personal-introduction'), { words: 0, hasAudio: false }, config);
        const browserRun = createBrowserRun(mic, () => Promise.resolve(), config);
        run.current = browserRun;
        const recording = runSpeakingItem(phases, browserRun.deps, setStatus, controller.signal);
        completion.current = recording.catch(() => null);
        return recording;
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => controller.abort(new DOMException('Left the item', 'AbortError'));
  }, [config]);

  const progress = status?.phase === 'recording' ? status.elapsedMs / status.maxMs : status?.phase === 'completed' ? 1 : 0;
  return (
    <div>
      <p className={styles.instructions}>{PROMPT}</p>
      <p className={styles.passage}>
        Please introduce yourself. For example, you could talk about one of the following: your interests, your plans for future study, why you
        want to study abroad, why you need to learn English, why you chose this test.
      </p>
      <div className={styles.statusBox} role={error ? 'alert' : undefined}>
        <strong>Recorded answer (not scored)</strong>
        <span role="status">{error ? `The microphone is not available: ${error}` : `Current status: ${statusText(status)}`}</span>
        <progress className={styles.progress} value={progress} max={1} aria-label="Recording progress" />
      </div>
    </div>
  );
}
