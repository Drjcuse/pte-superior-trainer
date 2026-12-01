import styles from './App.module.css';
import { targetTables } from './config.ts';
import { itemsInPart, testSpec } from './spec/index.ts';
import type { ItemSpec } from './spec/schema.ts';

const SKILL_LETTER = { listening: 'L', reading: 'R', writing: 'W', speaking: 'S' } as const;

function count(item: ItemSpec): string {
  const { min, max } = item.countPerMock;
  return min === max ? String(min) : `${min}–${max}`;
}

function skills(item: ItemSpec): string {
  return item.skills.length === 0 ? 'Unscored' : item.skills.map((s) => SKILL_LETTER[s]).join(' + ');
}

export function App() {
  const target = targetTables.superior;
  const { totalQuestions, scoredItemTypes } = testSpec.test;

  return (
    <div className={styles.page}>
      <header className={styles.topBar}>
        <h1 className={styles.title}>PTE Superior Trainer</h1>
        <p className={styles.target}>
          Target: Listening {target.listening} · Reading {target.reading} · Writing {target.writing} · Speaking{' '}
          {target.speaking}
        </p>
      </header>

      <main className={styles.main}>
        <p className={styles.lead}>
          The practice modes are being built. This page shows the test format the trainer follows: {scoredItemTypes}{' '}
          scored item types, {totalQuestions.min}–{totalQuestions.max} questions, tests taken from 7 August 2025.
        </p>

        {testSpec.parts.map((part) => (
          <section key={part.id} aria-labelledby={`part-${part.id}`}>
            <h2 id={`part-${part.id}`} className={styles.partTitle}>
              {part.name}{' '}
              <span className={styles.minutes}>
                {part.minutes.min}–{part.minutes.max} min
              </span>
            </h2>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Item type</th>
                  <th scope="col">Per test</th>
                  <th scope="col">Skills</th>
                </tr>
              </thead>
              <tbody>
                {itemsInPart(part.id).map((item) => (
                  <tr key={item.id}>
                    <th scope="row">{item.name}</th>
                    <td>{count(item)}</td>
                    <td>{skills(item)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </main>

      <footer className={styles.footer}>Not affiliated with Pearson. Scores are estimates, not PTE scores.</footer>
    </div>
  );
}
