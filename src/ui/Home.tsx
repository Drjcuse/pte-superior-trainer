import { targetTables } from '../config.ts';
import { typesWithContent } from '../content/load.ts';
import { itemsInPart, testSpec } from '../spec/index.ts';
import type { ItemSpec } from '../spec/schema.ts';
import { canDrill } from './Drill.tsx';
import styles from './ui.module.css';

const SKILL_LETTER = { listening: 'L', reading: 'R', writing: 'W', speaking: 'S' } as const;

function skills(item: ItemSpec): string {
  return item.skills.length === 0 ? 'Unscored' : item.skills.map((s) => SKILL_LETTER[s]).join(' + ');
}

export function Home() {
  const target = targetTables.superior;
  return (
    <>
      <p className={styles.muted}>
        Target: Listening {target.listening} · Reading {target.reading} · Writing {target.writing} · Speaking {target.speaking}. Pick an item type to
        drill, or take a full <a href="#/mock">mock exam</a>. <a href="#/analytics">Analytics</a> shows your weakest items.
      </p>
      {testSpec.parts.map((part) => (
        <section key={part.id} aria-labelledby={`part-${part.id}`}>
          <h2 id={`part-${part.id}`}>{part.name}</h2>
          <table className={styles.traits}>
            <thead>
              <tr>
                <th scope="col">Item type</th>
                <th scope="col">Skills</th>
                <th scope="col">Practice</th>
                <th scope="col">Strategy</th>
              </tr>
            </thead>
            <tbody>
              {itemsInPart(part.id).map((item) => (
                <tr key={item.id}>
                  <th scope="row">{item.name}</th>
                  <td>{skills(item)}</td>
                  <td>
                    {canDrill(item.id) && typesWithContent.has(item.id) ? (
                      <a href={`#/drill/${item.id}`} aria-label={`Drill ${item.name}`}>
                        Drill
                      </a>
                    ) : (
                      <span className={styles.muted}>Not yet</span>
                    )}
                  </td>
                  <td>
                    <a href={`#/coach/${item.id}`} aria-label={`Strategy for ${item.name}`}>
                      Strategy
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
