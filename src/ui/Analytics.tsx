import { useEffect, useState } from 'react';
import { dueEntries } from '../analytics/notebook.ts';
import { errorLog, weakest, type RunEstimate, type TypeLog } from '../analytics/stats.ts';
import { targetTables } from '../config.ts';
import { isContentTypeId } from '../content/schemas.ts';
import { useSettings } from '../settings.tsx';
import { itemSpec, testSpec } from '../spec/index.ts';
import { SKILLS, type Skill, type TraitId } from '../spec/schema.ts';
import { allAttempts, listNotebook, type Attempt } from '../storage/db.ts';
import { EstimateToggles } from './mock/MockResults.tsx';
import { finishedRunEstimates, loadCalibration, type CalibrationState } from './runData.ts';
import styles from './ui.module.css';

const SKILL_NAMES: Record<Skill, string> = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' };
const TRAIT_NAMES: Record<TraitId, string> = {
  content: 'Content',
  pronunciation: 'Pronunciation',
  'oral-fluency': 'Oral Fluency',
  vocabulary: 'Vocabulary',
  form: 'Form',
  grammar: 'Grammar',
  'development-structure-coherence': 'Development, Structure & Coherence',
  'general-linguistic-range': 'General Linguistic Range',
  'vocabulary-range': 'Vocabulary Range',
  spelling: 'Spelling',
};

const pct = (score: number, max: number) => (max === 0 ? '–' : `${Math.round((score / max) * 100)}%`);

const W = 260;
const H = 140;
const PAD = { top: 12, right: 12, bottom: 22, left: 30 };

/** One skill's estimate across mocks: a single line, the target as a dashed rule. */
function TrendChart({ skill, points, target, offset }: { skill: Skill; points: { label: string; value: number | null }[]; target: number; offset: number }) {
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value + offset]));
  const low = Math.max(10, Math.floor((Math.min(target, ...values) - 8) / 10) * 10);
  const high = Math.min(90, Math.ceil((Math.max(target, ...values) + 8) / 10) * 10);
  const x = (i: number) => PAD.left + (points.length === 1 ? (W - PAD.left - PAD.right) / 2 : (i / (points.length - 1)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - (v - low) / (high - low)) * (H - PAD.top - PAD.bottom);
  const plotted = points.flatMap((p, i) => (p.value === null ? [] : [{ ...p, i, v: Math.min(90, Math.max(10, p.value + offset)) }]));
  const path = plotted.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const last = plotted.at(-1);
  return (
    <figure className={styles.card} style={{ margin: 0 }}>
      <figcaption>
        <strong style={{ fontSize: '1rem', display: 'inline' }}>{SKILL_NAMES[skill]}</strong>{' '}
        <span className={styles.muted}>target {target}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${SKILL_NAMES[skill]} estimate by mock: ${plotted.map((p) => `${p.label} ${p.v}`).join(', ')}; target ${target}`}>
        {[low, high].map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#e3e8ee" strokeWidth={1} />
            <text x={PAD.left - 4} y={y(tick) + 4} textAnchor="end" fontSize={10} fill="#4a5563">
              {tick}
            </text>
          </g>
        ))}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(target)} y2={y(target)} stroke="#4a5563" strokeWidth={1} strokeDasharray="4 3" />
        <text x={W - PAD.right} y={y(target) - 4} textAnchor="end" fontSize={10} fill="#4a5563">
          target {target}
        </text>
        {path && <path d={path} fill="none" stroke="#257de0" strokeWidth={2} strokeLinejoin="round" />}
        {plotted.map((p) => (
          <g key={p.i}>
            <circle cx={x(p.i)} cy={y(p.v)} r={4} fill="#257de0" stroke="#ffffff" strokeWidth={2}>
              <title>
                {p.label}: {p.v} (target {target})
              </title>
            </circle>
            {/* A larger, invisible hit target for the hover tooltip. */}
            <circle cx={x(p.i)} cy={y(p.v)} r={10} fill="transparent">
              <title>
                {p.label}: {p.v} (target {target})
              </title>
            </circle>
          </g>
        ))}
        {last && (
          <text x={x(last.i)} y={y(last.v) - 8} textAnchor="middle" fontSize={11} fontWeight={600} fill="#1a1f26">
            {last.v}
          </text>
        )}
        {points.map((p, i) => (
          <text key={p.label} x={x(i)} y={H - 6} textAnchor="middle" fontSize={10} fill="#4a5563">
            {p.label}
          </text>
        ))}
      </svg>
    </figure>
  );
}

function SkillTrend({ runs, calibration }: { runs: RunEstimate[]; calibration: CalibrationState | null }) {
  const { config } = useSettings();
  const target = targetTables[config.targetTable];
  const offsets = calibration?.applied;
  if (runs.length === 0) return <p>No finished mocks yet. <a href="#/mock">Take a mock exam</a> to start the trend.</p>;
  const labels = runs.map((_run, i) => `#${i + 1}`);
  return (
    <>
      <div className={styles.cardGrid} style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(15rem, 1fr))' }}>
        {SKILLS.map((skill) => (
          <TrendChart
            key={skill}
            skill={skill}
            target={target[skill]}
            offset={offsets?.[skill] ?? 0}
            points={runs.map((run, i) => ({ label: labels[i]!, value: run.estimates[skill]?.scaled ?? null }))}
          />
        ))}
      </div>
      <details>
        <summary>Trend as a table</summary>
        <table className={styles.traits} aria-label="Skill trend">
          <thead>
            <tr>
              <th scope="col">Mock</th>
              {SKILLS.map((skill) => (
                <th scope="col" key={skill}>
                  {SKILL_NAMES[skill]} (target {target[skill]})
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((run, i) => (
              <tr key={run.runId}>
                <th scope="row">
                  <a href={`#/mock/result/${run.runId}`}>
                    {labels[i]} {run.mockId.replace(/^mock-/, 'Mock ')}, {new Date(run.at).toLocaleDateString()}
                  </a>
                </th>
                {SKILLS.map((skill) => {
                  const estimate = run.estimates[skill];
                  return <td key={skill}>{estimate ? Math.min(90, Math.max(10, estimate.scaled + (offsets?.[skill] ?? 0))) : 'n/a'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className={styles.muted}>
        Heuristic estimates ({config.skillPooling === 'item-mean' ? 'items averaged' : 'raw points pooled'}),{' '}
        {offsets && SKILLS.some((s) => offsets[s] !== 0) ? 'calibrated' : 'uncalibrated'}. Not PTE scores.
      </p>
    </>
  );
}

function ErrorLog({ log }: { log: TypeLog[] }) {
  if (log.length === 0) return <p>No scored attempts yet.</p>;
  // In test order, as on the Practice page.
  const order = new Map(testSpec.items.map((item, i) => [item.id, i]));
  const sorted = log.toSorted((a, b) => order.get(a.type)! - order.get(b.type)!);
  return (
    <table className={styles.traits} aria-label="Error log">
      <thead>
        <tr>
          <th scope="col">Item type</th>
          <th scope="col">Attempts</th>
          <th scope="col">Points earned</th>
          <th scope="col">By trait</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => (
          <tr key={row.type}>
            <th scope="row">{itemSpec(row.type).name}</th>
            <td>{row.attempts}</td>
            <td>{pct(row.points.score, row.points.max)}</td>
            <td>
              {(Object.entries(row.traits) as [TraitId, { score: number; max: number }][])
                .filter(([, p]) => p.max > 0)
                .map(([trait, p]) => `${TRAIT_NAMES[trait]} ${pct(p.score, p.max)}`)
                .join(' · ') || '–'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Where the points go: weakest spots, the error log, the skill trend and the mistake notebook. */
export function Analytics() {
  const { config } = useSettings();
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [runs, setRuns] = useState<RunEstimate[]>([]);
  const [due, setDue] = useState(0);
  const [calibration, setCalibration] = useState<CalibrationState | null>(null);

  useEffect(() => {
    let current = true;
    void Promise.all([allAttempts(), finishedRunEstimates(config), listNotebook(), loadCalibration(config)]).then(([all, estimates, notebook, cal]) => {
      if (!current) return;
      setAttempts(all);
      setRuns(estimates);
      setDue(dueEntries(notebook, new Date().toISOString()).length);
      setCalibration(cal);
    });
    return () => {
      current = false;
    };
  }, [config]);

  if (!attempts) return <p>Loading…</p>;
  const log = errorLog(attempts);
  const weak = weakest(log);

  return (
    <>
      <h2>Analytics</h2>
      <p className={styles.muted}>From your newest 20 scored attempts of each item type, drills and mocks together.</p>

      <h3>Weakest 5</h3>
      {weak.length === 0 ? (
        <p>Nothing to rank yet: drill a few items first.</p>
      ) : (
        <ol className={styles.cardGrid} aria-label="Weakest 5">
          {weak.map((w) => (
            <li key={`${w.type}-${w.trait}`} className={styles.card}>
              <strong>{pct(w.points.score, w.points.max)}</strong>
              {itemSpec(w.type).name}
              {w.trait ? ` · ${TRAIT_NAMES[w.trait]}` : ''}
              <br />
              <span className={styles.muted}>
                {w.attempts} attempt{w.attempts === 1 ? '' : 's'}
              </span>
              <br />
              {isContentTypeId(w.type) && <a href={`#/drill/${w.type}`}>Drill {itemSpec(w.type).name}</a>}
            </li>
          ))}
        </ol>
      )}

      <h3>Mistake notebook</h3>
      <p>
        {due > 0 ? `${due} word${due === 1 ? '' : 's'} from Write from Dictation and Listening blanks due for re-drill. ` : 'No words due today. '}
        <a href="#/notebook">Open the notebook</a>
      </p>

      <h3>Skill trend across mocks</h3>
      <EstimateToggles calibration={calibration} />
      <SkillTrend runs={runs} calibration={calibration} />

      <h3>Error log by item type and trait</h3>
      <ErrorLog log={log} />
    </>
  );
}
