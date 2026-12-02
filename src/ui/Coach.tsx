import { COACHING, MIC_TECHNIQUE, TEMPLATE_WARNING } from '../coach/coach.ts';
import { isContentTypeId } from '../content/schemas.ts';
import { TRAIT_LABELS } from '../engine/score.ts';
import { itemsInPart, itemSpec, testSpec } from '../spec/index.ts';
import { ITEM_TYPE_IDS, type ItemTypeId } from '../spec/schema.ts';
import styles from './ui.module.css';

export function isCoachable(id: string): id is ItemTypeId {
  return (ITEM_TYPE_IDS as readonly string[]).includes(id);
}

const SKILL_NAMES = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' } as const;

/** What the item scores, straight from the spec. */
function scoredLine(type: ItemTypeId): string {
  const { scoring } = itemSpec(type);
  switch (scoring.method) {
    case 'unscored':
      return 'Not scored.';
    case 'traits':
      return scoring.traits
        .map((trait) => `${TRAIT_LABELS[trait.id]} ${trait.max ?? 'varies'}${trait.humanReviewed ? ' (human-reviewed)' : ''}`)
        .join(' · ');
    case 'plus-minus':
      return '+1 for each correct option, −1 for each wrong one; never below 0.';
    case 'adjacent-pairs':
      return '1 point for each correctly ordered adjacent pair.';
    case 'per-blank':
      return '1 point for each correct blank.';
    case 'per-word':
      return '1 point for each correctly spelled word.';
    case 'single-answer':
      return '1 point for the correct answer.';
  }
}

/** One item type: what is scored, what zeroes it, the technique, the top 3 mistakes. */
function CoachItem({ type }: { type: ItemTypeId }) {
  const spec = itemSpec(type);
  const coaching = COACHING[type];
  const openTask = ['describe-image', 'retell-lecture', 'summarize-group-discussion', 'respond-to-situation', 'write-essay'].includes(type);
  return (
    <article aria-labelledby="coach-title">
      <p>
        <a href="#/coach">All strategies</a>
      </p>
      <h2 id="coach-title">{spec.name}</h2>
      <p className={styles.muted}>
        {spec.skills.length ? spec.skills.map((s) => SKILL_NAMES[s]).join(' + ') : 'Unscored'} · {spec.countPerMock.min === spec.countPerMock.max ? spec.countPerMock.min : `${spec.countPerMock.min}–${spec.countPerMock.max}`} per test
      </p>
      <p>{coaching.leverage}</p>

      <h3>What is scored</h3>
      <p>{scoredLine(type)}</p>
      {spec.scoring.zeroTriggers.length > 0 && (
        <>
          <h3>What scores zero</h3>
          <ul>
            {spec.scoring.zeroTriggers.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </>
      )}
      {openTask && <p className={styles.note}>{TEMPLATE_WARNING}</p>}

      <h3>Technique</h3>
      <ol>
        {coaching.technique.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>

      <h3>Top 3 mistakes</h3>
      <ol>
        {coaching.mistakes.map((mistake) => (
          <li key={mistake}>{mistake}</li>
        ))}
      </ol>

      {spec.response.kind === 'record' && (
        <>
          <h3>Mic technique</h3>
          <ul>
            {MIC_TECHNIQUE.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </>
      )}
      {isContentTypeId(type) && (
        <p>
          <a className={styles.primary} href={`#/drill/${type}`}>
            Drill {spec.name}
          </a>
        </p>
      )}
    </article>
  );
}

/** The strategy coach: an overview, or one item type. */
export function Coach({ type }: { type?: ItemTypeId }) {
  if (type) return <CoachItem type={type} />;
  return (
    <>
      <h2>Strategy coach</h2>
      <p>One screen per item type: what is scored, what scores zero, the technique and the three mistakes that cost the most.</p>
      <h3>Mic technique</h3>
      <ul>
        {MIC_TECHNIQUE.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      <h3>Templates</h3>
      <p>{TEMPLATE_WARNING}</p>
      {testSpec.parts.map((part) => (
        <section key={part.id} aria-labelledby={`coach-${part.id}`}>
          <h3 id={`coach-${part.id}`}>{part.name}</h3>
          <ul>
            {itemsInPart(part.id).map((item) => (
              <li key={item.id}>
                <a href={`#/coach/${item.id}`}>{item.name}</a> <span className={styles.muted}>· {COACHING[item.id].leverage}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
