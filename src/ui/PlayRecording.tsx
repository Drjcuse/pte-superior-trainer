import { useEffect, useRef, useState } from 'react';
import { decodeAudio, playBuffer } from '../engine/audio.ts';
import styles from './ui.module.css';

type State = { kind: 'idle' } | { kind: 'playing'; seconds: number } | { kind: 'played'; seconds: number } | { kind: 'error' };

/** Plays a recorded answer back through Web Audio. `load` fetches the audio when needed. */
export function PlayRecording({ load, label = 'Play recording' }: { load: () => Promise<Blob | undefined>; label?: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(new DOMException('Left', 'AbortError')), []);

  async function play() {
    controller.current = new AbortController();
    try {
      const blob = await load();
      if (!blob) throw new Error('Recording not found');
      const buffer = await decodeAudio(await blob.arrayBuffer());
      setState({ kind: 'playing', seconds: buffer.duration });
      await playBuffer(buffer, controller.current.signal);
      setState({ kind: 'played', seconds: buffer.duration });
    } catch {
      if (!controller.current.signal.aborted) setState({ kind: 'error' });
    }
  }

  return (
    <span className={styles.playback}>
      <button type="button" className={styles.secondary} onClick={() => void play()} disabled={state.kind === 'playing'}>
        {label}
      </button>
      <span role="status">
        {state.kind === 'playing' && `Playing (${state.seconds.toFixed(1)} s)`}
        {state.kind === 'played' && `Played (${state.seconds.toFixed(1)} s)`}
        {state.kind === 'error' && 'This recording could not be played.'}
      </span>
    </span>
  );
}
