import { useEffect, useState } from 'react';
import { loadItems } from '../content/load.ts';
import { isContentTypeId, type ContentItem, type ContentTypeId } from '../content/schemas.ts';
import { itemSpec } from '../spec/index.ts';
import { saveAttempt, type Attempt } from '../storage/db.ts';
import { ObjectiveItem } from './items/ObjectiveItem.tsx';
import { SpeakingItem, type SpeakingContent } from './items/SpeakingItem.tsx';
import { WritingItem } from './items/WritingItem.tsx';
import styles from './ui.module.css';

/** Describe Image needs the chart renderer, which is not built yet. */
export function canDrill(type: string): type is ContentTypeId {
  return isContentTypeId(type) && type !== 'describe-image';
}

function ItemView({ item, onSaved }: { item: ContentItem; onSaved(): void }) {
  const base = (): Omit<Attempt, 'response' | 'score' | 'max' | 'hasRecording'> => ({
    itemId: item.id,
    type: item.type,
    mode: 'drill',
    at: new Date().toISOString(),
  });
  const save = (attempt: Attempt, recording?: { blob: Blob; mimeType: string }) => void saveAttempt(attempt, recording).then(onSaved);

  switch (item.type) {
    case 'describe-image':
      return null;
    case 'read-aloud':
    case 'repeat-sentence':
    case 'retell-lecture':
    case 'answer-short-question':
    case 'summarize-group-discussion':
    case 'respond-to-situation':
      return (
        <SpeakingItem
          item={item satisfies SpeakingContent}
          onDone={(recording) =>
            save(
              { ...base(), response: null, score: null, max: null, hasRecording: true, recordingMs: recording.durationMs, stopReason: recording.stopReason },
              recording,
            )
          }
        />
      );
    case 'summarize-written-text':
    case 'write-essay':
    case 'summarize-spoken-text':
      return (
        <WritingItem
          item={item}
          onDone={(outcome, response) => save({ ...base(), response, score: outcome.score, max: outcome.max, hasRecording: false })}
        />
      );
    default:
      return (
        <ObjectiveItem
          item={item}
          onDone={(outcome, response) => save({ ...base(), response, score: outcome.score, max: outcome.max, hasRecording: false })}
        />
      );
  }
}

/** Drill mode: one item type, unlimited retries, feedback after every attempt. */
export function Drill({ type }: { type: ContentTypeId }) {
  const spec = itemSpec(type);
  const [items, setItems] = useState<ContentItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let current = true;
    void loadItems(type).then((loaded) => current && setItems(loaded));
    return () => {
      current = false;
    };
  }, [type]);

  if (!items) return <p>Loading…</p>;
  const item = items[index];
  if (!item) return <p>No items of this type yet.</p>;

  const go = (nextIndex: number) => {
    setIndex(nextIndex);
    setAttempt((n) => n + 1);
    setSaved(false);
  };

  return (
    <div className={styles.exam}>
      <header className={styles.examBar}>
        <h2>{spec.name}</h2>
        <span>
          Drill · item {index + 1} of {items.length}
        </span>
      </header>
      <div className={styles.examBody}>
        <ItemView key={`${item.id}-${attempt}`} item={item} onSaved={() => setSaved(true)} />
      </div>
      <footer className={styles.examFooter}>
        <span role="status" className={styles.muted}>
          {saved ? 'Attempt saved.' : ''}
        </span>
        <button type="button" className={styles.secondary} onClick={() => go(index)}>
          Try again
        </button>
        <button type="button" className={styles.primary} onClick={() => go((index + 1) % items.length)}>
          Next
        </button>
      </footer>
    </div>
  );
}
