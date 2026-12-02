import { useEffect, useRef, useState } from 'react';
import { loadDrillItems, loadItems } from '../content/load.ts';
import { drillOrder, randomOrder } from '../engine/order.ts';
import { testFlag } from '../lib/testFlags.ts';
import { isContentTypeId, type ContentItem, type ContentTypeId } from '../content/schemas.ts';
import { itemSpec } from '../spec/index.ts';
import type { Outcome } from '../engine/score.ts';
import { attemptsOfType, saveAttempt, updateAttempt, type Attempt } from '../storage/db.ts';
import { ObjectiveItem } from './items/ObjectiveItem.tsx';
import { SpeakingItem } from './items/SpeakingItem.tsx';
import { WritingItem } from './items/WritingItem.tsx';
import { ReportItem } from './ReportItem.tsx';
import styles from './ui.module.css';

/** The per-trait scores of an outcome, keyed by trait. */
function traitScores(outcome: Outcome): NonNullable<Attempt['traits']> {
  return Object.fromEntries(outcome.lines.flatMap((line) => (line.trait ? [[line.trait, { score: line.score, max: line.max }]] : [])));
}

export function canDrill(type: string): type is ContentTypeId {
  return isContentTypeId(type);
}

function ItemView({ item, onSaved }: { item: ContentItem; onSaved(): void }) {
  const base = (): Omit<Attempt, 'response' | 'score' | 'max' | 'hasRecording'> => ({
    itemId: item.id,
    type: item.type,
    mode: 'drill',
    at: new Date().toISOString(),
  });
  /** The saved attempt for a spoken answer, so its score can be added once it is transcribed. */
  const spokenAttempt = useRef<Promise<number> | null>(null);
  const save = (attempt: Attempt, recording?: { blob: Blob; mimeType: string }) => void saveAttempt(attempt, recording).then(onSaved);

  switch (item.type) {
    case 'describe-image':
    case 'read-aloud':
    case 'repeat-sentence':
    case 'retell-lecture':
    case 'answer-short-question':
    case 'summarize-group-discussion':
    case 'respond-to-situation':
      return (
        <SpeakingItem
          item={item}
          onRecorded={(recording) => {
            const attempt = { ...base(), response: null, score: null, max: null, hasRecording: true, recordingMs: recording.durationMs, stopReason: recording.stopReason };
            spokenAttempt.current = saveAttempt(attempt, recording).then((id) => {
              onSaved();
              return id;
            });
          }}
          onScored={(outcome, transcript) =>
            void spokenAttempt.current?.then((id) => updateAttempt(id, { score: outcome.score, max: outcome.max, traits: traitScores(outcome), transcript: transcript.text }))
          }
        />
      );
    case 'summarize-written-text':
    case 'write-essay':
    case 'summarize-spoken-text':
      return (
        <WritingItem
          item={item}
          onDone={(outcome, response) => save({ ...base(), response, score: outcome.score, max: outcome.max, traits: traitScores(outcome), hasRecording: false })}
        />
      );
    default:
      return (
        <ObjectiveItem
          item={item}
          onDone={(outcome, response) => save({ ...base(), response, score: outcome.score, max: outcome.max, traits: traitScores(outcome), hasRecording: false })}
        />
      );
  }
}

/**
 * Drill mode: one item type, unlimited retries, feedback after every attempt. Items reserved
 * for mocks are left out; unseen items come first, then the weakest and longest-ago.
 */
export function Drill({ type }: { type: ContentTypeId }) {
  const spec = itemSpec(type);
  const [items, setItems] = useState<ContentItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let current = true;
    const pool = testFlag('all-items') ? loadItems(type) : loadDrillItems(type);
    void Promise.all([pool, attemptsOfType(type)]).then(([loaded, past]) => {
      if (current) setItems(drillOrder(loaded, past, testFlag('id-order') ? (unseen) => [...unseen] : randomOrder));
    });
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
        <ReportItem key={item.id} item={item} />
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
