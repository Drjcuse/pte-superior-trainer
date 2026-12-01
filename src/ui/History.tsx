import { useEffect, useState } from 'react';
import { itemSpec } from '../spec/index.ts';
import { getRecording, listAttempts, type Attempt } from '../storage/db.ts';
import { PlayRecording } from './PlayRecording.tsx';
import styles from './ui.module.css';

/** Every saved attempt, newest first, with playback for recorded answers. */
export function History() {
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  useEffect(() => {
    void listAttempts().then(setAttempts);
  }, []);

  if (!attempts) return <p>Loading…</p>;
  if (attempts.length === 0) return <p>No attempts yet. Drill an item and it will appear here.</p>;
  return (
    <>
      <h2>History</h2>
      <table className={styles.traits}>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Item</th>
            <th scope="col">Score</th>
            <th scope="col">Recording</th>
          </tr>
        </thead>
        <tbody>
          {attempts.map((attempt) => (
            <tr key={attempt.id}>
              <td>{new Date(attempt.at).toLocaleString()}</td>
              <th scope="row">
                {itemSpec(attempt.type).name} ({attempt.itemId})
              </th>
              <td>{attempt.score === null ? 'Not scored' : `${attempt.score} / ${attempt.max}`}</td>
              <td>
                {attempt.hasRecording && attempt.id !== undefined ? (
                  <PlayRecording label={`Play ${attempt.itemId}`} load={async () => (await getRecording(attempt.id!))?.blob} />
                ) : (
                  '–'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
