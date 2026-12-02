import { useEffect, useState } from 'react';
import mocks from '../../../content/mocks.json';
import type { MockPlan } from '../../content/pools.ts';
import { composeMock, newRun, scoredCount, type MockRun } from '../../engine/mock.ts';
import { openMic } from '../../engine/mic.ts';
import { createMockRun, listMockRuns, putMockRun } from '../../storage/db.ts';
import styles from '../ui.module.css';

const plan = mocks as MockPlan;

function mockName(mockId: string): string {
  return mockId.replace(/^mock-/, 'Mock ');
}

/** The five mock exams: start one, resume the one in progress, or open past results. */
export function MockList() {
  const [runs, setRuns] = useState<MockRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void listMockRuns().then(setRuns);
  }, []);

  if (!runs) return <p>Loading…</p>;
  const active = runs.find((run) => run.status === 'in-progress');

  async function start(index: number) {
    setStarting(true);
    setError(null);
    try {
      // Ask for the microphone now, while the click still counts as a user gesture.
      await openMic();
      const set = plan.mocks[index]!;
      const id = await createMockRun(newRun(set.id, composeMock(set, index), new Date().toISOString()));
      window.location.hash = `#/mock/run/${id}`;
    } catch (reason) {
      setError(`The microphone is needed for the speaking questions. Allow microphone access for this site, then try again. (${reason instanceof Error ? reason.message : String(reason)})`);
      setStarting(false);
    }
  }

  async function abandon(run: MockRun) {
    if (!window.confirm('Abandon this mock? Questions not yet answered are not scored, and it will not count in your trend.')) return;
    await putMockRun({ ...run, status: 'abandoned' });
    setRuns(await listMockRuns());
  }

  return (
    <>
      <h2>Mock exams</h2>
      <p>
        A full test in the real order with the real timers: about two hours, no pause and no going back. Each question is answered once: there is no
        replay, no re-recording and no score until the end. Use a headset, mic to the side of your mouth. If the page reloads, the test carries on
        where it was; a recording that was cut off counts as unanswered.
      </p>
      {active && (
        <div className={styles.note} role="status">
          <strong>{mockName(active.mockId)} is in progress</strong> (question {active.position + 1} of {active.slots.length}).{' '}
          <a href={`#/mock/run/${active.id}`}>Resume</a>{' '}
          <button type="button" className={styles.secondary} onClick={() => void abandon(active)}>
            Abandon
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <table className={styles.traits}>
        <thead>
          <tr>
            <th scope="col">Mock</th>
            <th scope="col">Questions</th>
            <th scope="col">Taken</th>
            <th scope="col">Start</th>
          </tr>
        </thead>
        <tbody>
          {plan.mocks.map((set, index) => {
            const taken = runs.filter((run) => run.mockId === set.id && run.status === 'finished');
            return (
              <tr key={set.id}>
                <th scope="row">{mockName(set.id)}</th>
                <td>{scoredCount(composeMock(set, index))} + Personal Introduction</td>
                <td>
                  {taken.length === 0
                    ? 'Not yet'
                    : taken.map((run) => (
                        <a key={run.id} href={`#/mock/result/${run.id}`} className={styles.inlineLink}>
                          {new Date(run.finishedAt ?? run.startedAt).toLocaleDateString()}
                        </a>
                      ))}
                </td>
                <td>
                  <button type="button" className={styles.primary} disabled={!!active || starting} onClick={() => void start(index)} aria-label={`Start ${mockName(set.id)}`}>
                    {taken.length > 0 ? 'Retake' : 'Start'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={styles.muted}>A retaken mock repeats questions you have seen, so its estimate flatters you.</p>
      {runs.some((run) => run.status === 'abandoned') && (
        <p className={styles.muted}>
          Abandoned:{' '}
          {runs
            .filter((run) => run.status === 'abandoned')
            .map((run) => (
              <a key={run.id} href={`#/mock/result/${run.id}`} className={styles.inlineLink}>
                {mockName(run.mockId)} ({new Date(run.startedAt).toLocaleDateString()})
              </a>
            ))}
        </p>
      )}
    </>
  );
}
