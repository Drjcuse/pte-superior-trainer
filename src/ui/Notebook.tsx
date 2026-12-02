import { useEffect, useRef, useState } from 'react';
import { BOX_DAYS, dueEntries, LEARNED_BOX, review, type NotebookEntry } from '../analytics/notebook.ts';
import { loadItem } from '../content/load.ts';
import { playItemAudio } from '../engine/itemAudio.ts';
import { useConfig } from '../settings.tsx';
import { listNotebook, putNotebookEntries } from '../storage/db.ts';
import styles from './ui.module.css';

/** Plays the sentence the word came from (replay is allowed here: this is practice). */
function PlayButton({ entry }: { entry: NotebookEntry }) {
  const [state, setState] = useState<'idle' | 'playing' | 'error'>('idle');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  return (
    <button
      type="button"
      className={styles.secondary}
      disabled={state === 'playing'}
      onClick={() => {
        controller.current?.abort();
        const next = new AbortController();
        controller.current = next;
        setState('playing');
        void loadItem(entry.type, entry.itemId)
          .then((item) => (item ? playItemAudio(item, next.signal) : Promise.reject(new Error('missing'))))
          .then(
            () => setState('idle'),
            () => !next.signal.aborted && setState('error'),
          );
      }}
    >
      {state === 'playing' ? 'Playing…' : state === 'error' ? 'Could not play: try again' : 'Play the recording'}
    </button>
  );
}

/** The WFD / Listening-blanks mistake notebook, re-drilled on a spaced-repetition schedule. */
export function Notebook() {
  const config = useConfig();
  const [entries, setEntries] = useState<NotebookEntry[] | null>(null);
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState<{ correct: boolean; entry: NotebookEntry } | null>(null);
  const [nowIso] = useState(() => new Date().toISOString());

  useEffect(() => {
    void listNotebook().then(setEntries);
  }, []);

  if (!entries) return <p>Loading…</p>;
  const due = dueEntries(entries, nowIso);
  const current = feedback ? null : due[0];

  async function check(entry: NotebookEntry) {
    const result = review(entry, answer, new Date().toISOString(), {
      caseSensitive: config.typedAnswersCaseSensitive,
      punctuationSensitive: config.typedAnswersPunctuationSensitive,
    });
    await putNotebookEntries([result.entry]);
    setEntries((list) => list!.map((e) => (e.key === entry.key ? result.entry : e)));
    setFeedback({ correct: result.correct, entry });
    setAnswer('');
  }

  return (
    <>
      <h2>Mistake notebook</h2>
      <p className={styles.muted}>
        Words you missed in Write from Dictation and Listening fill-in-the-blanks. A word you get right comes back after{' '}
        {BOX_DAYS.join(', ')} days, then counts as learned; a word you get wrong comes back tomorrow.
      </p>
      {feedback && (
        <div className={styles.note} role="status">
          {feedback.correct ? (
            <p>Right: “{feedback.entry.heard}”.</p>
          ) : (
            <p>
              Not quite. The word is “{feedback.entry.heard}”. It comes back tomorrow.
            </p>
          )}
          <button type="button" className={styles.primary} onClick={() => setFeedback(null)}>
            {due.length > 0 ? 'Next word' : 'Done'}
          </button>
        </div>
      )}
      {current ? (
        <section aria-label="Re-drill" className={styles.card}>
          <p>
            {due.length} due today. Listen, then type the missing word.
          </p>
          <PlayButton key={current.key} entry={current} />
          <p className={styles.passage}>{current.context}</p>
          <p className={styles.muted}>Last time you typed: {current.typed ? `“${current.typed}”` : 'nothing'}.</p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void check(current);
            }}
          >
            <input
              type="text"
              className={styles.dictation}
              aria-label="The missing word"
              value={answer}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              onChange={(event) => setAnswer(event.target.value)}
            />
            <button type="submit" className={styles.primary}>
              Check
            </button>
          </form>
        </section>
      ) : (
        !feedback && <p>Nothing due today.</p>
      )}

      {entries.length > 0 && (
        <>
          <h3>All words</h3>
          <table className={styles.traits} aria-label="Notebook">
            <thead>
              <tr>
                <th scope="col">Heard</th>
                <th scope="col">You typed</th>
                <th scope="col">Item</th>
                <th scope="col">Misses</th>
                <th scope="col">Next due</th>
              </tr>
            </thead>
            <tbody>
              {entries
                .toSorted((a, b) => a.due.localeCompare(b.due))
                .map((entry) => (
                  <tr key={entry.key}>
                    <th scope="row">{entry.heard}</th>
                    <td>{entry.typed ?? '(nothing)'}</td>
                    <td>{entry.itemId}</td>
                    <td>{entry.misses}</td>
                    <td>{entry.box >= LEARNED_BOX ? 'learned' : entry.due}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
