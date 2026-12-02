import { useEffect, useState } from 'react';
import { itemSpec } from '../spec/index.ts';
import { useSettings } from '../settings.tsx';
import { exportData, getRecording, listAttempts, type Attempt } from '../storage/db.ts';
import { PlayRecording } from './PlayRecording.tsx';
import styles from './ui.module.css';

/** Downloads attempts, item reports and settings as one JSON file. */
function ExportButton() {
  const { config } = useSettings();
  return (
    <button
      type="button"
      onClick={() =>
        void exportData(config).then((data) => {
          const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
          const link = document.createElement('a');
          link.href = url;
          link.download = `pte-trainer-${data.exportedAt.slice(0, 10)}.json`;
          link.click();
          URL.revokeObjectURL(url);
        })
      }
    >
      Export data (JSON)
    </button>
  );
}

/** Every saved attempt, newest first, with playback for recorded answers. */
export function History() {
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  useEffect(() => {
    void listAttempts().then(setAttempts);
  }, []);

  if (!attempts) return <p>Loading…</p>;
  if (attempts.length === 0)
    return (
      <>
        <p>No attempts yet. Drill an item and it will appear here.</p>
        <ExportButton />
      </>
    );
  return (
    <>
      <h2>History</h2>
      <p>
        <ExportButton /> Attempts, item reports and settings. Recordings stay on this device.
      </p>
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
