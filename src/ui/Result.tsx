import type { Outcome } from '../engine/score.ts';
import styles from './ui.module.css';

/** The score for one attempt, with each number labelled exact or estimate. */
export function Result({ outcome }: { outcome: Outcome }) {
  const hasEstimate = outcome.lines.some((line) => line.confidence !== 'exact');
  return (
    <section className={styles.result} aria-label="Result">
      <p className={styles.total}>
        Score: <strong>{outcome.score}</strong> / {outcome.max}
        {hasEstimate && <span className={styles.tag}>estimate</span>}
      </p>
      {outcome.lines.length + (outcome.unavailable?.length ?? 0) > 1 && (
        <table className={styles.traits}>
          <thead>
            <tr>
              <th scope="col">Trait</th>
              <th scope="col">Score</th>
              <th scope="col">How it was scored</th>
            </tr>
          </thead>
          <tbody>
            {outcome.lines.map((line) => (
              <tr key={line.label}>
                <th scope="row">{line.label}</th>
                <td>
                  {line.score} / {line.max}
                </td>
                <td>{line.confidence === 'exact' ? 'official rule' : line.confidence}</td>
              </tr>
            ))}
            {outcome.unavailable?.map((line) => (
              <tr key={line.label}>
                <th scope="row">{line.label}</th>
                <td>n/a</td>
                <td>not counted: {line.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {outcome.notes.length > 0 && (
        <>
          <h3>Why you lost points</h3>
          <ul>
            {outcome.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </>
      )}
      {hasEstimate && <p className={styles.muted}>Estimates are heuristics, not PTE scores. Human raters and Pearson's engines score these traits in the real test.</p>}
    </section>
  );
}
