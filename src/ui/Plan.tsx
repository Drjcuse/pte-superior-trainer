import { useEffect, useState } from 'react';
import { CHECKPOINTS, checkpointDates, validScores, type CheckpointId, type StudyPlan } from '../analytics/plan.ts';
import { CALIBRATION_WINDOW_DAYS } from '../analytics/stats.ts';
import { useSettings } from '../settings.tsx';
import { SKILLS, type Skill } from '../spec/schema.ts';
import { loadPlan, savePlan } from '../storage/local.ts';
import { EstimateToggles } from './mock/MockResults.tsx';
import { loadCalibration, type CalibrationState } from './runData.ts';
import styles from './ui.module.css';

const SKILL_NAMES: Record<Skill, string> = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' };
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function ResultForm({ id, plan, suggestedDate, onSave }: { id: CheckpointId; plan: StudyPlan; suggestedDate: string | null; onSave(plan: StudyPlan): void }) {
  const saved = plan.results[id];
  const [date, setDate] = useState(saved?.date ?? suggestedDate ?? '');
  const [scores, setScores] = useState<Partial<Record<Skill, number>>>(saved?.scores ?? {});
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      aria-label={`Official scores: ${CHECKPOINTS.find((c) => c.id === id)!.label}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!date) return setError('Enter the date of the test.');
        if (!validScores(scores)) return setError('Enter all four scores, each a whole number from 10 to 90.');
        setError(null);
        onSave({ ...plan, results: { ...plan.results, [id]: { date, scores } } });
      }}
    >
      <label className={styles.setting}>
        <span>Test date</span>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      {SKILLS.map((skill) => (
        <label key={skill} className={styles.setting}>
          <span>{SKILL_NAMES[skill]}</span>
          <input
            type="number"
            min={10}
            max={90}
            step={1}
            value={scores[skill] ?? ''}
            onChange={(event) => setScores((s) => ({ ...s, [skill]: event.target.valueAsNumber }))}
          />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className={styles.primary}>
        Save official scores
      </button>{' '}
      {saved && (
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            const { [id]: _removed, ...rest } = plan.results;
            onSave({ ...plan, results: rest });
          }}
        >
          Remove
        </button>
      )}
    </form>
  );
}

/** The study plan: Scored Practice Test checkpoints and the calibration they give. */
export function Plan() {
  const { config } = useSettings();
  const [plan, setPlan] = useState<StudyPlan>(loadPlan);
  const [calibration, setCalibration] = useState<CalibrationState | null>(null);

  useEffect(() => {
    let current = true;
    void loadCalibration(config).then((state) => current && setCalibration(state));
    return () => {
      current = false;
    };
  }, [config, plan]);

  const update = (next: StudyPlan) => {
    savePlan(next);
    setPlan(next);
  };
  const dates = checkpointDates(plan);

  return (
    <>
      <h2>Plan</h2>
      <p>
        Take a Pearson Scored Practice Test at three points: the start, the midpoint and the final week. Enter the official scores here. Each is paired
        with your latest mock finished up to {CALIBRATION_WINDOW_DAYS} days before it, and the difference (official minus this app's estimate) becomes
        a per-skill calibration you can apply to every estimate.
      </p>
      <div className={styles.toggles}>
        <label className={styles.setting}>
          <span>Plan starts</span>
          <input type="date" value={plan.startDate ?? ''} onChange={(event) => update({ ...plan, startDate: event.target.value || null })} />
        </label>
        <label className={styles.setting}>
          <span>Test date</span>
          <input type="date" value={plan.testDate ?? ''} onChange={(event) => update({ ...plan, testDate: event.target.value || null })} />
        </label>
      </div>

      {CHECKPOINTS.map((checkpoint) => {
        const result = plan.results[checkpoint.id];
        const pair = result && calibration?.pairs.find((p) => p.official.date === result.date && SKILLS.every((skill) => p.official.scores[skill] === result.scores[skill]));
        return (
          <section key={checkpoint.id} className={styles.group} aria-labelledby={`cp-${checkpoint.id}`}>
            <h3 id={`cp-${checkpoint.id}`}>
              {checkpoint.label}
              {dates[checkpoint.id] ? `: around ${new Date(`${dates[checkpoint.id]}T12:00:00`).toLocaleDateString()}` : ''}
            </h3>
            <p className={styles.muted}>{checkpoint.advice}</p>
            <ResultForm key={JSON.stringify(plan.results[checkpoint.id] ?? null)} id={checkpoint.id} plan={plan} suggestedDate={dates[checkpoint.id]} onSave={update} />
            {result &&
              (pair ? (
                <p>
                  Compared with {pair.run.mockId.replace(/^mock-/, 'Mock ')} ({new Date(pair.run.at).toLocaleDateString()}):{' '}
                  {SKILLS.map((skill) => `${SKILL_NAMES[skill]} ${pair.differences[skill] === null ? 'n/a' : signed(pair.differences[skill])}`).join(', ')}{' '}
                  (official minus app estimate).
                </p>
              ) : (
                <p className={styles.muted}>No finished mock in the {CALIBRATION_WINDOW_DAYS} days before this test, so it does not calibrate anything yet.</p>
              ))}
          </section>
        );
      })}

      <h3>Calibration</h3>
      {calibration && calibration.pairs.length > 0 ? (
        <p>
          Offsets from {calibration.pairs.length} official result{calibration.pairs.length === 1 ? '' : 's'}:{' '}
          {SKILLS.map((skill) => `${SKILL_NAMES[skill]} ${signed(calibration.computed[skill])}`).join(', ')}.
        </p>
      ) : (
        <p className={styles.muted}>No calibration yet.</p>
      )}
      <EstimateToggles calibration={calibration} />
    </>
  );
}
