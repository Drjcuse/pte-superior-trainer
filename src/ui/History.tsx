import { defaultConfig, type AppConfig } from '../config.ts';
import { useEffect, useState } from 'react';
import { itemSpec } from '../spec/index.ts';
import { useSettings } from '../settings.tsx';
import { allAttempts, exportData, getRecording, listAttempts, listMockRuns, listNotebook, listReports, writeImport, type Attempt } from '../storage/db.ts';
import { mergePlan, parseImport, planImport } from '../storage/importFile.ts';
import { loadPlan, markBackedUp, savePlan } from '../storage/local.ts';
import { PlayRecording } from './PlayRecording.tsx';
import styles from './ui.module.css';

/** Downloads attempts, mock runs, the notebook, the plan, item reports and settings as one JSON file. */
function ExportButton() {
  const { config } = useSettings();
  return (
    <button
      type="button"
      onClick={() =>
        void exportData(config, loadPlan()).then((data) => {
          markBackedUp(data.exportedAt);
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

/** Reads a backup file and merges it in: nothing already here is duplicated. */
function ImportButton({ onImported }: { onImported(): void }) {
  const { update } = useSettings();
  const [message, setMessage] = useState<string | null>(null);
  const [withSettings, setWithSettings] = useState(false);

  async function read(file: File) {
    try {
      const incoming = parseImport(JSON.parse(await file.text()));
      const existing = { attempts: await allAttempts(), reports: await listReports(), mockRuns: await listMockRuns(), notebook: await listNotebook() };
      const { write, summary } = planImport(existing, incoming);
      await writeImport(write);
      savePlan(mergePlan(loadPlan(), incoming.plan));
      if (withSettings && incoming.settings && typeof incoming.settings === 'object') {
        // Only known settings, with the same kind of value as the default.
        const known = Object.entries(incoming.settings).filter(([key, value]) => key in defaultConfig && typeof value === typeof defaultConfig[key as keyof AppConfig]);
        update(Object.fromEntries(known) as Partial<AppConfig>);
      }
      setMessage(
        `Imported ${summary.attempts} attempts, ${summary.mockRuns} mock runs, ${summary.notebook} notebook words and ${summary.reports} reports. ` +
          `${summary.skipped} already here were skipped. Recordings are not in backups, so imported answers cannot be played back.`,
      );
      onImported();
    } catch (error) {
      setMessage(`Nothing was imported. ${error instanceof SyntaxError ? 'The file is not JSON.' : error instanceof Error ? error.message : String(error)}`);
    }
  }

  return (
    <div className={styles.toggles}>
      <label className={styles.setting}>
        <span>Import a backup (JSON)</span>
        <input
          type="file"
          accept="application/json,.json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void read(file);
            event.target.value = '';
          }}
        />
      </label>
      <label className={styles.setting}>
        <input type="checkbox" checked={withSettings} onChange={(event) => setWithSettings(event.target.checked)} />
        <span>Also restore the backup's settings</span>
      </label>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

/** Every saved attempt, newest first, with playback for recorded answers. */
export function History() {
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    void listAttempts().then(setAttempts);
  }, [version]);
  const backup = (
    <>
      <p>
        <ExportButton /> Everything you have saved except recordings, which stay on this device. Back up weekly: the browser can clear its storage.
      </p>
      <ImportButton onImported={() => setVersion((n) => n + 1)} />
    </>
  );

  if (!attempts) return <p>Loading…</p>;
  if (attempts.length === 0)
    return (
      <>
        <p>No attempts yet. Drill an item and it will appear here.</p>
        {backup}
      </>
    );
  return (
    <>
      <h2>History</h2>
      {backup}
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
                {itemSpec(attempt.type).name} ({attempt.itemId}){attempt.mode === 'mock' ? ' · mock' : ''}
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
