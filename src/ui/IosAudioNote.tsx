import { useEffect, useState } from 'react';
import { hasAudioFile } from '../engine/itemAudio.ts';
import { isIOS } from '../engine/platform.ts';
import styles from './ui.module.css';

/**
 * Shown on iOS only, and only while an item still relies on the browser's speech
 * synthesis: iOS voices are weak and can interfere with recording.
 */
export function IosAudioNote({ itemId }: { itemId: string }) {
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    let current = true;
    if (isIOS()) void hasAudioFile(itemId).then((has) => current && setNeeded(!has));
    return () => {
      current = false;
    };
  }, [itemId]);
  return needed ? <p className={styles.note}>iOS: listening items unreliable until audio pack is generated.</p> : null;
}
