import { useEffect, useRef, useState } from 'react';
import { breakdown, costliest, skillEstimates } from '../../analytics/stats.ts';
import { skillContributions } from '../../scoring/skills.ts';
import { targetTables, type TargetTableId } from '../../config.ts';
import type { MockRun } from '../../engine/mock.ts';
import { pendingSpeech, scorePendingSpeech } from '../../engine/speechQueue.ts';
import { useSettings } from '../../settings.tsx';
import { itemSpec, testSpec } from '../../spec/index.ts';
import { SKILLS, type ItemTypeId, type Skill } from '../../spec/schema.ts';
import { attemptsOfRun, clearUnscoredReasons, getMockRun, type Attempt } from '../../storage/db.ts';
import { loadCalibration, type CalibrationState } from '../runData.ts';
import styles from '../ui.module.css';

const SKILL_NAMES: Record<Skill, string> = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' };

/** How a type's points are worked out: the official rule exactly, or a heuristic. */
function basis(type: ItemTypeId): string {
  const method = itemSpec(type).scoring.method;
  if (method !== 'traits') return 'official rule';
  return itemSpec(type).response.kind === 'record' ? 'estimate (from speech recognition)' : 'estimate (Form by official rule)';
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

/** Target table and calibration switches, shared by the results and the analytics screens. */
export function EstimateToggles({ calibration }: { calibration: CalibrationState | null }) {
  const { config, update } = useSettings();
  const hasCalibration = (calibration?.pairs.length ?? 0) > 0;
  return (
    <div className={styles.toggles}>
      <label className={styles.setting}>
        <span>Compare with</span>
        <select value={config.targetTable} onChange={(event) => update({ targetTable: event.target.value as TargetTableId })}>
          {(Object.keys(targetTables) as TargetTableId[]).map((id) => (
            <option key={id} value={id}>
              {targetTables[id].label}: L{targetTables[id].listening} R{targetTables[id].reading} W{targetTables[id].writing} S{targetTables[id].speaking}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.setting}>
        <input type="checkbox" checked={config.applyCalibration} disabled={!hasCalibration} onChange={(event) => update({ applyCalibration: event.target.checked })} />
        <span>
          Calibrate with my official results
          {hasCalibration
            ? ` (${SKILLS.map((skill) => `${SKILL_NAMES[skill][0]} ${signed(calibration!.computed[skill])}`).join(', ')})`
            : ' (enter a Scored Practice Test result in the Plan first)'}
        </span>
      </label>
    </div>
  );
}

/** The four skill estimates against the chosen targets, every number labelled. */
export function SkillTable({ attempts, calibration }: { attempts: readonly Attempt[]; calibration: CalibrationState | null }) {
  const { config } = useSettings();
  const offsets = calibration?.applied;
  const estimates = skillEstimates(attempts, config, offsets);
  const target = targetTables[config.targetTable];
  const method = config.skillPooling === 'item-mean' ? 'items averaged' : 'raw points pooled';
  const label = `heuristic estimate (${method}), ${offsets && SKILLS.some((skill) => offsets[skill] !== 0) ? 'calibrated' : 'uncalibrated'}`;
  return (
    <table className={styles.traits} aria-label="Skill estimates">
      <thead>
        <tr>
          <th scope="col">Skill</th>
          <th scope="col">Estimate</th>
          <th scope="col">Target</th>
          <th scope="col">Gap</th>
          <th scope="col">Items</th>
          <th scope="col">Raw points</th>
          <th scope="col">What this is</th>
        </tr>
      </thead>
      <tbody>
        {SKILLS.map((skill) => {
          const estimate = estimates[skill];
          const gap = estimate ? estimate.scaled - target[skill] : null;
          return (
            <tr key={skill}>
              <th scope="row">{SKILL_NAMES[skill]}</th>
              <td>{estimate ? estimate.scaled : 'n/a'}</td>
              <td>{target[skill]}</td>
              <td className={gap === null ? undefined : gap < 0 ? styles.below : styles.above}>{gap === null ? '–' : signed(gap)}</td>
              <td>{estimate ? estimate.items : '–'}</td>
              <td>{estimate ? `${estimate.score} / ${estimate.max}` : '–'}</td>
              <td>
                {label}
                {offsets && offsets[skill] !== 0 ? ` (${signed(offsets[skill])})` : ''}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * How much each item type contributed to each skill. Every skill is split into 100 points by
 * the chosen pooling; a cell shows the points the type earned of the points it carries.
 */
export function ContributionTable({ attempts }: { attempts: readonly Attempt[] }) {
  const { config } = useSettings();
  const results = attempts.flatMap((a) => (a.score !== null && a.max !== null && a.max > 0 ? [{ type: a.type, score: a.score, max: a.max }] : []));
  const bySkill = skillContributions(results, config.skillPooling);
  const types = [...new Set(SKILLS.flatMap((skill) => bySkill[skill].map((c) => c.type)))].toSorted(
    (a, b) => testSpec.items.findIndex((i) => i.id === a) - testSpec.items.findIndex((i) => i.id === b),
  );
  const points = (n: number) => (Math.round(n * 1000) / 10).toFixed(1);
  return (
    <>
      <p className={styles.muted}>
        Each skill is shared out as 100 points
        {config.skillPooling === 'item-mean'
          ? ', in equal parts per question (a question in two skills counts in both)'
          : ' in proportion to each question’s raw maximum'}
        . A cell reads: points earned / points the item type carries in that skill. The bottom row is the skill’s total before scaling to 10–90.
      </p>
      <table className={styles.traits} aria-label="Contribution to each skill">
        <thead>
          <tr>
            <th scope="col">Item type</th>
            {SKILLS.map((skill) => (
              <th scope="col" key={skill}>
                {SKILL_NAMES[skill]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {types.map((type) => (
            <tr key={type}>
              <th scope="row">{itemSpec(type).name}</th>
              {SKILLS.map((skill) => {
                const c = bySkill[skill].find((row) => row.type === type);
                return <td key={skill}>{c ? `${points(c.earned)} / ${points(c.weight)}` : ''}</td>;
              })}
            </tr>
          ))}
          <tr>
            <th scope="row">Total</th>
            {SKILLS.map((skill) => (
              <td key={skill}>
                <strong>{bySkill[skill].length ? `${points(bySkill[skill].reduce((sum, c) => sum + c.earned, 0))} / 100` : '–'}</strong>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </>
  );
}

/** The results of one mock: skills against targets, each item type, and where the points went. */
export function MockResults({ runId }: { runId: number }) {
  const { config } = useSettings();
  const [run, setRun] = useState<MockRun | null | undefined>(undefined);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [left, setLeft] = useState<number | null>(null);
  const [calibration, setCalibration] = useState<CalibrationState | null>(null);
  const [retries, setRetries] = useState(0);
  // Read through a ref: changing a display setting must not start the scoring again.
  const configRef = useRef(config);
  useEffect(() => {
    configRef.current = config;
  });

  useEffect(() => {
    let current = true;
    void (async () => {
      const loaded = await getMockRun(runId);
      if (!current) return;
      setRun(loaded ?? null);
      if (!loaded) return;
      setAttempts(await attemptsOfRun(runId));
      // Recordings are transcribed after the test; finish any still waiting.
      if ((await pendingSpeech(runId)).length > 0) {
        await scorePendingSpeech(runId, configRef.current, (n) => current && setLeft(n));
        if (current) setAttempts(await attemptsOfRun(runId));
      }
    })();
    return () => {
      current = false;
    };
  }, [runId, retries]);

  useEffect(() => {
    let current = true;
    void loadCalibration(config).then((state) => current && setCalibration(state));
    return () => {
      current = false;
    };
  }, [config]);

  if (run === undefined) return <p>Loading…</p>;
  if (run === null) return <p role="alert">This mock run does not exist.</p>;

  const rows = breakdown(attempts);
  const lost = costliest(attempts);
  const unscored = attempts.filter((a) => a.score === null);
  const unanswered = attempts.filter((a) => a.unanswered);
  const answered = new Set(attempts.map((a) => a.position));
  const missing = run.slots.filter((slot, position) => slot.type !== 'personal-introduction' && !answered.has(position)).length;

  return (
    <>
      <h2>
        Results: {run.mockId.replace(/^mock-/, 'Mock ')}
        {run.status === 'abandoned' && ' (abandoned)'}
      </h2>
      <p className={styles.muted}>
        {run.finishedAt ? `Finished ${new Date(run.finishedAt).toLocaleString()}.` : `Started ${new Date(run.startedAt).toLocaleString()}.`} These are
        heuristic estimates, not PTE scores:{' '}
        {config.skillPooling === 'item-mean'
          ? 'each answer counts as its share of its own maximum, every answer weighs the same within a skill (an answer in two skills counts in both), and the average is mapped onto 10–90.'
          : 'raw points are pooled per skill (long items such as Read Aloud weigh most), and the pooled share is mapped onto 10–90.'}{' '}
        Pearson's own scaling is not published. Change the method in Settings.
      </p>
      {left !== null && left > 0 && (
        <p role="status">Transcribing your spoken answers: {left} left. Speaking scores fill in as they finish.</p>
      )}
      {missing > 0 && <p className={styles.muted}>{missing} questions were never reached and are not counted.</p>}

      <EstimateToggles calibration={calibration} />
      <SkillTable attempts={attempts} calibration={calibration} />

      <h3>What each item type contributed to each skill</h3>
      <ContributionTable attempts={attempts} />

      <h3>By item type</h3>
      <table className={styles.traits} aria-label="Item types">
        <thead>
          <tr>
            <th scope="col">Item type</th>
            <th scope="col">Questions</th>
            <th scope="col">Points</th>
            <th scope="col">Share</th>
            <th scope="col">How it was scored</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.type}>
              <th scope="row">{itemSpec(row.type).name}</th>
              <td>
                {row.questions}
                {row.scored < row.questions ? ` (${row.questions - row.scored} not scored)` : ''}
              </td>
              <td>{row.points.max > 0 ? `${row.points.score} / ${row.points.max}` : '–'}</td>
              <td>{row.points.max > 0 ? `${Math.round((row.points.score / row.points.max) * 100)}%` : '–'}</td>
              <td>{basis(row.type)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>The questions that cost the most points</h3>
      {lost.length === 0 ? (
        <p>No points lost on any scored question.</p>
      ) : (
        <>
          <p className={styles.muted}>Raw points lost. A Read Aloud is worth a point per word, so long items rank high: the share column evens that out.</p>
          <table className={styles.traits} aria-label="Points lost">
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Item type</th>
                <th scope="col">Points lost</th>
                <th scope="col">Share of the item lost</th>
              </tr>
            </thead>
            <tbody>
              {lost.map((row) => (
                <tr key={`${row.position}-${row.itemId}`}>
                  <th scope="row">{row.position === undefined ? row.itemId : `Q${row.position + 1} (${row.itemId})`}</th>
                  <td>{itemSpec(row.type).name}</td>
                  <td>
                    {row.lost} of {row.max}
                  </td>
                  <td>{Math.round((row.lost / row.max) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {(unscored.length > 0 || unanswered.length > 0) && (
        <>
          <h3>Not answered or not scored</h3>
          <ul>
            {unanswered.map((a) => (
              <li key={a.id}>
                Q{(a.position ?? 0) + 1} {itemSpec(a.type).name}:{' '}
                {a.unanswered === 'time' ? 'time ran out (scored 0)' : a.unanswered === 'interrupted' ? 'the page reloaded during the recording (scored 0)' : 'skipped before recording (scored 0)'}
              </li>
            ))}
            {unscored.map((a) => (
              <li key={a.id}>
                Q{(a.position ?? 0) + 1} {itemSpec(a.type).name}: {a.unscoredReason ? `not scored, left out of the estimate (${a.unscoredReason})` : 'waiting to be transcribed'}
              </li>
            ))}
          </ul>
          {unscored.some((a) => a.unscoredReason) && (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void clearUnscoredReasons(unscored.flatMap((a) => (a.unscoredReason && a.id !== undefined ? [a.id] : []))).then(() => setRetries((n) => n + 1))}
            >
              Retry transcription
            </button>
          )}
        </>
      )}
      <p>
        <a href="#/analytics">Analytics across all attempts</a> · <a href="#/mock">Mock exams</a>
      </p>
    </>
  );
}
