import { useEffect, useRef, useState } from 'react';
import type { ContentItem } from '../content/schemas.ts';
import { playItemAudio } from '../engine/itemAudio.ts';
import { now } from '../lib/clock.ts';
import { IosAudioNote } from './IosAudioNote.tsx';
import styles from './ui.module.css';

type Status = { kind: 'waiting'; secondsLeft: number } | { kind: 'playing' } | { kind: 'done' } | { kind: 'error'; message: string };

function wait(seconds: number, onTick: (left: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const endsAt = now() + seconds * 1000;
    const tick = () => {
      const left = Math.ceil((endsAt - now()) / 1000);
      if (left <= 0) {
        window.clearInterval(timer);
        resolve();
      } else onTick(left);
    };
    const timer = window.setInterval(tick, 100);
    signal.addEventListener('abort', () => {
      window.clearInterval(timer);
      reject(signal.reason as Error);
    });
    tick();
  });
}

interface Props {
  item: ContentItem;
  /** Seconds to read the question before the audio starts. */
  prepSeconds: number;
  /** Drill only: the test itself never replays audio. */
  allowReplay: boolean;
  /** Mock resumed after a reload: the audio already played once and is not played again. */
  alreadyPlayed?: boolean;
  onEnded?: () => void;
}

/** The status box for a listening prompt: countdown, then the audio once. */
export function PromptAudio({ item, prepSeconds, allowReplay, alreadyPlayed = false, onEnded }: Props) {
  const [status, setStatus] = useState<Status>(alreadyPlayed ? { kind: 'done' } : { kind: 'waiting', secondsLeft: prepSeconds });
  const [plays, setPlays] = useState(0);
  // Held in a ref so that a new callback does not restart the audio.
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  });

  useEffect(() => {
    if (alreadyPlayed && plays === 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      if (plays === 0 && prepSeconds > 0) await wait(prepSeconds, (secondsLeft) => setStatus({ kind: 'waiting', secondsLeft }), signal);
      setStatus({ kind: 'playing' });
      await playItemAudio(item, signal);
      setStatus({ kind: 'done' });
      onEndedRef.current?.();
    })().catch((error: unknown) => {
      if (!signal.aborted) setStatus({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    });
    return () => controller.abort(new DOMException('Left the item', 'AbortError'));
  }, [item, prepSeconds, plays, alreadyPlayed]);

  return (
    <>
      <IosAudioNote itemId={item.id} />
      <div className={styles.statusBox} role="status">
      <strong>Audio</strong>
      <span>
        {status.kind === 'waiting' && `Beginning in ${status.secondsLeft} seconds`}
        {status.kind === 'playing' && 'Playing'}
        {status.kind === 'done' && (alreadyPlayed && plays === 0 ? 'Completed (the audio played before the page reloaded; it is not played again)' : 'Completed')}
        {status.kind === 'error' && `Could not play: ${status.message}`}
      </span>
      {allowReplay && status.kind !== 'playing' && status.kind !== 'waiting' && (
        <button type="button" className={styles.secondary} onClick={() => setPlays((n) => n + 1)}>
          Replay
        </button>
      )}
      </div>
    </>
  );
}
