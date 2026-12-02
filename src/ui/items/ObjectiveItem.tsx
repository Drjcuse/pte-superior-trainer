import { useState } from 'react';
import { gaps, spokenText } from '../../content/markup.ts';
import { scoreObjective, type ObjectiveItem as Item, type ObjectiveResponse, type Outcome } from '../../engine/score.ts';
import { scoreBlanks } from '../../scoring/index.ts';
import { useConfig } from '../../settings.tsx';
import { itemSpec } from '../../spec/index.ts';
import { shuffled } from '../hooks.ts';
import { PromptAudio } from '../PromptAudio.tsx';
import { Result } from '../Result.tsx';
import styles from '../ui.module.css';
import { Choices, DragDropBlanks, DropdownBlanks, HighlightWords, Reorder, TypedBlanks } from './bodies.tsx';

const INSTRUCTIONS: Record<Item['type'], string> = {
  'fib-dropdown': 'Choose the best word for each blank.',
  'mc-multiple-reading': 'Read the text and answer the question. More than one response is correct.',
  'reorder-paragraphs': 'The text boxes are in a random order. Put them in the correct order.',
  'fib-drag-drop': 'Fill each blank with a word from the box. There are more words than blanks.',
  'mc-single-reading': 'Read the text and answer the question. Only one response is correct.',
  'mc-multiple-listening': 'Listen to the recording and answer the question. More than one response is correct.',
  'fib-listening': 'You will hear a recording. Type the missing words in each blank.',
  'highlight-correct-summary': 'You will hear a recording. Choose the paragraph that best summarises it.',
  'mc-single-listening': 'Listen to the recording and answer the question. Only one response is correct.',
  'select-missing-word': 'The last word or group of words is replaced by a beep. Choose the correct option to complete the recording.',
  'highlight-incorrect-words': 'The transcript differs from what the speaker says. Select the words that are different.',
  'write-from-dictation': 'You will hear a sentence. Type the sentence exactly as you hear it.',
};

/** The response before she has answered anything (also what an unreached mock question scores). */
export function emptyResponse(item: Item): ObjectiveResponse {
  switch (item.type) {
    case 'reorder-paragraphs': {
      const inOrder = item.paragraphs.map((_, index) => index);
      const mixed = shuffled(inOrder, item.id);
      // A shuffle can land on the right answer; start from a different order if so.
      return { kind: 'order', order: mixed.every((p, i) => p === i) ? inOrder.toReversed() : mixed };
    }
    case 'fib-dropdown':
    case 'fib-drag-drop':
      return { kind: 'blanks', values: gaps(item.text).map(() => null) };
    case 'fib-listening':
      return { kind: 'blanks', values: gaps(item.audio.text).map(() => null) };
    case 'highlight-incorrect-words':
      return { kind: 'words', selected: [] };
    case 'write-from-dictation':
      return { kind: 'text', text: '' };
    default:
      return { kind: 'choices', selected: [] };
  }
}

/** Mock exam: no checking, no key, no replay. The answer goes to the runner as it changes. */
export interface ObjectiveExam {
  initial: ObjectiveResponse | undefined;
  audioPlayed: boolean;
  onChange(response: ObjectiveResponse): void;
}

type Props = { item: Item } & ({ exam?: undefined; onDone(outcome: Outcome, response: ObjectiveResponse): void } | { exam: ObjectiveExam; onDone?: undefined });

/** One objective item. Drill: answer, check, then see the key and the reasons. Mock: answer only. */
export function ObjectiveItem({ item, onDone, exam }: Props) {
  const config = useConfig();
  const spec = itemSpec(item.type);
  const [response, setResponseState] = useState(() => exam?.initial ?? emptyResponse(item));
  const setResponse = (next: ObjectiveResponse) => {
    setResponseState(next);
    exam?.onChange(next);
  };
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const revealed = outcome !== null;
  const prepSeconds = spec.prep.kind === 'fixed' ? spec.prep.seconds : 0;

  const check = () => {
    const result = scoreObjective(item, response, config);
    setOutcome(result);
    onDone?.(result, response);
  };

  const choices = response.kind === 'choices' ? response.selected : [];
  const values = response.kind === 'blanks' ? response.values : [];
  const setChoices = (selected: number[]) => setResponse({ kind: 'choices', selected });
  const setValues = (next: (string | null)[]) => setResponse({ kind: 'blanks', values: next });

  return (
    <div>
      <p className={styles.instructions}>{INSTRUCTIONS[item.type]}</p>
      {'audio' in item && <PromptAudio item={item} prepSeconds={prepSeconds} allowReplay={!exam} alreadyPlayed={exam?.audioPlayed ?? false} />}
      {'passage' in item && <p className={styles.passage}>{item.passage}</p>}
      {'question' in item && <p className={styles.question}>{item.question}</p>}

      {(item.type === 'mc-multiple-reading' || item.type === 'mc-multiple-listening') && (
        <Choices name={item.id} options={item.options} multiple selected={choices} onChange={setChoices} revealed={revealed} />
      )}
      {(item.type === 'mc-single-reading' ||
        item.type === 'mc-single-listening' ||
        item.type === 'highlight-correct-summary' ||
        item.type === 'select-missing-word') && (
        <Choices name={item.id} options={item.options} multiple={false} selected={choices} onChange={setChoices} revealed={revealed} />
      )}
      {item.type === 'fib-dropdown' && (
        <DropdownBlanks id={item.id} text={item.text} distractors={item.distractors} values={values} onChange={setValues} revealed={revealed} />
      )}
      {item.type === 'fib-drag-drop' && (
        <DragDropBlanks id={item.id} text={item.text} distractors={item.distractors} values={values} onChange={setValues} revealed={revealed} />
      )}
      {item.type === 'fib-listening' && (
        <TypedBlanks
          text={item.audio.text}
          values={values}
          onChange={setValues}
          revealed={revealed}
          correct={
            revealed
              ? scoreBlanks(values, gaps(item.audio.text).map((gap) => gap.answer), {
                  caseSensitive: config.typedAnswersCaseSensitive,
                  punctuationSensitive: config.typedAnswersPunctuationSensitive,
                }).correct
              : null
          }
        />
      )}
      {item.type === 'reorder-paragraphs' && response.kind === 'order' && (
        <Reorder paragraphs={item.paragraphs} order={response.order} onChange={(order) => setResponse({ kind: 'order', order })} revealed={revealed} />
      )}
      {item.type === 'highlight-incorrect-words' && response.kind === 'words' && (
        <HighlightWords text={item.audio.text} selected={response.selected} onChange={(selected) => setResponse({ kind: 'words', selected })} revealed={revealed} />
      )}
      {item.type === 'write-from-dictation' && response.kind === 'text' && (
        <input
          type="text"
          className={styles.dictation}
          aria-label="Your sentence"
          value={response.text}
          disabled={revealed}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          onChange={(event) => setResponse({ kind: 'text', text: event.target.value })}
        />
      )}

      {!revealed && !exam && (
        <button type="button" className={styles.primary} onClick={check}>
          Check answer
        </button>
      )}
      {outcome && (
        <>
          <Result outcome={outcome} />
          {'explanation' in item && <p>{item.explanation}</p>}
          {item.type !== 'fib-listening' && item.type !== 'highlight-incorrect-words' && 'audio' in item && (
            <details>
              <summary>Transcript</summary>
              <p className={styles.passage}>{spokenText(item.audio.text)}</p>
            </details>
          )}
        </>
      )}
    </div>
  );
}
