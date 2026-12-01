// The answer areas for the objective items. Each is a controlled component:
// it shows the current response and reports changes, and holds no scoring logic.
import { useMemo, useState, type DragEvent } from 'react';
import { segments, transcriptWords } from '../../content/markup.ts';
import { shuffled } from '../hooks.ts';
import styles from '../ui.module.css';

interface Option {
  text: string;
  correct: boolean;
}

interface ChoiceProps {
  name: string;
  options: readonly Option[];
  multiple: boolean;
  selected: number[];
  onChange(selected: number[]): void;
  /** After checking: lock the answer and mark the correct options. */
  revealed: boolean;
}

export function Choices({ name, options, multiple, selected, onChange, revealed }: ChoiceProps) {
  const toggle = (index: number) => {
    if (!multiple) onChange([index]);
    else onChange(selected.includes(index) ? selected.filter((i) => i !== index) : [...selected, index]);
  };
  return (
    <ul className={styles.options}>
      {options.map((option, index) => {
        const chosen = selected.includes(index);
        return (
          <li key={option.text}>
            <label className={`${styles.option} ${chosen ? styles.chosen : ''}`}>
              <input
                type={multiple ? 'checkbox' : 'radio'}
                name={name}
                checked={chosen}
                disabled={revealed}
                onChange={() => toggle(index)}
              />
              <span>{option.text}</span>
              {revealed && option.correct && <span className={styles.correctMark}>Correct answer</span>}
              {revealed && !option.correct && chosen && <span className={styles.wrongMark}>Wrong</span>}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

interface BlanksProps {
  id: string;
  text: string;
  values: (string | null)[];
  onChange(values: (string | null)[]): void;
  revealed: boolean;
}

function setAt<T>(values: readonly T[], index: number, value: T): T[] {
  return values.map((current, i) => (i === index ? value : current));
}

function Verdict({ revealed, value, answer }: { revealed: boolean; value: string | null; answer: string }) {
  if (!revealed) return null;
  return value === answer ? <span className={styles.correctMark}>✓</span> : <span className={styles.wrongMark}>{answer}</span>;
}

/** Reading & Writing Fill in the Blanks: one dropdown per gap. */
export function DropdownBlanks({ id, text, values, onChange, revealed, distractors }: BlanksProps & { distractors: readonly (readonly string[])[] }) {
  return (
    <p className={styles.passage}>
      {segments(text).map((segment) => {
        if (segment.kind === 'text') return segment.text;
        const { index, gap } = segment;
        const choices = shuffled([gap.answer, ...(distractors[index] ?? [])], `${id}-${index}`);
        return (
          <span key={index} className={styles.gapWrap}>
            <select
              aria-label={`Blank ${index + 1}`}
              value={values[index] ?? ''}
              disabled={revealed}
              onChange={(event) => onChange(setAt(values, index, event.target.value || null))}
            >
              <option value="">Select</option>
              {choices.map((choice) => (
                <option key={choice}>{choice}</option>
              ))}
            </select>
            <Verdict revealed={revealed} value={values[index] ?? null} answer={gap.answer} />
          </span>
        );
      })}
    </p>
  );
}

/**
 * Reading Fill in the Blanks: drag a word from the bank into a gap, or select a word
 * and then a gap with the keyboard. Words can go back to the bank or move between gaps.
 */
export function DragDropBlanks({ id, text, values, onChange, revealed, distractors }: BlanksProps & { distractors: readonly string[] }) {
  const parts = useMemo(() => segments(text), [text]);
  const bank = useMemo(
    () => shuffled([...parts.flatMap((p) => (p.kind === 'gap' ? [p.gap.answer] : [])), ...distractors], id),
    [parts, distractors, id],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const unused = bank.filter((word) => !values.includes(word));

  /** Puts a word in a gap (taking it out of any other gap), or clears the gap. */
  const place = (index: number, word: string | null) => {
    onChange(values.map((current, i) => (i === index ? word : current === word ? null : current)));
    setPicked(null);
  };
  const onDrop = (event: DragEvent, index: number | null) => {
    event.preventDefault();
    const word = event.dataTransfer.getData('text/plain');
    if (index === null) onChange(values.map((current) => (current === word ? null : current)));
    else if (bank.includes(word)) place(index, word);
  };
  const draggable = (word: string) => ({
    draggable: !revealed,
    onDragStart: (event: DragEvent) => event.dataTransfer.setData('text/plain', word),
  });

  return (
    <>
      <p className={styles.passage}>
        {parts.map((segment) => {
          if (segment.kind === 'text') return segment.text;
          const { index, gap } = segment;
          const value = values[index] ?? null;
          return (
            <span key={index} className={styles.gapWrap}>
              <button
                type="button"
                className={`${styles.dropGap} ${value ? styles.filled : ''}`}
                aria-label={value ? `Blank ${index + 1}: ${value}. Press to remove.` : `Blank ${index + 1}, empty`}
                disabled={revealed}
                onClick={() => place(index, picked)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => onDrop(event, index)}
                {...(value ? draggable(value) : {})}
              >
                {value ?? ' '}
              </button>
              <Verdict revealed={revealed} value={value} answer={gap.answer} />
            </span>
          );
        })}
      </p>
      <div className={styles.bank} aria-label="Word bank" onDragOver={(event) => event.preventDefault()} onDrop={(event) => onDrop(event, null)}>
        {unused.map((word) => (
          <button
            key={word}
            type="button"
            className={`${styles.bankWord} ${picked === word ? styles.chosen : ''}`}
            aria-pressed={picked === word}
            disabled={revealed}
            onClick={() => setPicked(picked === word ? null : word)}
            {...draggable(word)}
          >
            {word}
          </button>
        ))}
      </div>
      {!revealed && <p className={styles.muted}>Drag a word into a blank, or select a word and then a blank. Select a filled blank to empty it.</p>}
    </>
  );
}

/** Listening Fill in the Blanks: type into the gaps; Tab moves to the next one. */
export function TypedBlanks({ text, values, onChange, revealed, correct }: Omit<BlanksProps, 'id'> & { correct: boolean[] | null }) {
  return (
    <p className={styles.passage}>
      {segments(text).map((segment) => {
        if (segment.kind === 'text') return segment.text;
        const { index, gap } = segment;
        return (
          <span key={index} className={styles.gapWrap}>
            <input
              type="text"
              className={styles.typedGap}
              aria-label={`Blank ${index + 1}`}
              value={values[index] ?? ''}
              disabled={revealed}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              onChange={(event) => onChange(setAt(values, index, event.target.value))}
            />
            {revealed && (correct?.[index] ? <span className={styles.correctMark}>✓</span> : <span className={styles.wrongMark}>{gap.answer}</span>)}
          </span>
        );
      })}
    </p>
  );
}

interface ReorderProps {
  paragraphs: readonly string[];
  /** Paragraph indexes in the order currently shown. */
  order: number[];
  onChange(order: number[]): void;
  revealed: boolean;
}

/** Re-order Paragraphs: drag a box, or move it with the arrow buttons. */
export function Reorder({ paragraphs, order, onChange, revealed }: ReorderProps) {
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    onChange(next);
  };
  return (
    <ol className={styles.reorder}>
      {order.map((paragraph, position) => (
        <li
          key={paragraph}
          className={styles.reorderBox}
          draggable={!revealed}
          onDragStart={(event) => event.dataTransfer.setData('text/plain', String(position))}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            move(Number(event.dataTransfer.getData('text/plain')), position);
          }}
        >
          <span className={styles.reorderText}>
            {paragraphs[paragraph]}
            {revealed && <span className={styles.muted}> (correct position: {paragraph + 1})</span>}
          </span>
          <span className={styles.reorderButtons}>
            <button type="button" aria-label={`Move paragraph ${position + 1} up`} disabled={revealed || position === 0} onClick={() => move(position, position - 1)}>
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move paragraph ${position + 1} down`}
              disabled={revealed || position === order.length - 1}
              onClick={() => move(position, position + 1)}
            >
              ↓
            </button>
          </span>
        </li>
      ))}
    </ol>
  );
}

interface HighlightProps {
  text: string;
  selected: number[];
  onChange(selected: number[]): void;
  revealed: boolean;
}

/** Highlight Incorrect Words: click a word to mark it; click again to clear it. */
export function HighlightWords({ text, selected, onChange, revealed }: HighlightProps) {
  return (
    <p className={styles.passage}>
      {transcriptWords(text).map((entry, index) => {
        const chosen = selected.includes(index);
        return (
          // The transcript never changes order, so the position is a stable key.
          // oxlint-disable-next-line react/no-array-index-key
          <span key={index}>
            <button
              type="button"
              className={`${styles.word} ${chosen ? styles.chosen : ''}`}
              aria-pressed={chosen}
              disabled={revealed}
              onClick={() => onChange(chosen ? selected.filter((i) => i !== index) : [...selected, index])}
            >
              {entry.word}
            </button>
            {revealed && entry.changedFrom && <span className={styles.wrongMark}>{entry.changedFrom}</span>}{' '}
          </span>
        );
      })}
    </p>
  );
}
