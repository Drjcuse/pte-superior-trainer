import { useEffect, useRef, useState } from 'react';
import { spokenText } from '../../content/markup.ts';
import { scoreWriting, type Outcome, type WritingItem as Item } from '../../engine/score.ts';
import { loadSpellChecker } from '../../engine/spelling.ts';
import { countWords } from '../../lib/text.ts';
import { useConfig } from '../../settings.tsx';
import { itemSpec } from '../../spec/index.ts';
import { formatClock, useCountdown } from '../hooks.ts';
import { PromptAudio } from '../PromptAudio.tsx';
import { Result } from '../Result.tsx';
import styles from '../ui.module.css';

const INSTRUCTIONS: Record<Item['type'], string> = {
  'summarize-written-text': 'Read the passage and summarise it in one sentence. You have 10 minutes. Your response is judged on the quality of your writing and on how well it presents the key points.',
  'write-essay': 'You have 20 minutes to plan, write and revise an essay of 200-300 words on the topic below.',
  'summarize-spoken-text': 'You will hear a short lecture. Write a summary for a fellow student who was not present, in 50-70 words. You have 10 minutes.',
};

/** Mock exam: no Submit and no result; the runner's clock ends the item. */
export interface WritingExam {
  initial: string | undefined;
  audioPlayed: boolean;
  onChange(text: string): void;
}

type Props = { item: Item } & ({ exam?: undefined; onDone(outcome: Outcome, response: string): void } | { exam: WritingExam; onDone?: undefined });

/** A typed response with the test's own tools: word count and Cut / Copy / Paste. */
export function WritingItem({ item, onDone, exam }: Props) {
  const config = useConfig();
  const response = itemSpec(item.type).response;
  const seconds = response.kind === 'item-timer' ? response.seconds : 0;
  const [text, setTextState] = useState(exam?.initial ?? '');
  const setText = (next: string) => {
    setTextState(next);
    exam?.onChange(next);
  };
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [checking, setChecking] = useState(false);
  const [spellingUnavailable, setSpellingUnavailable] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const clipboard = useRef('');
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  });

  // The dictionaries are large, so they load only now that a writing item is open.
  const spellChecker = useRef<Promise<(word: string) => boolean> | null>(null);
  useEffect(() => {
    spellChecker.current = loadSpellChecker(config.spellingVariants);
    spellChecker.current.catch(() => {});
  }, [config.spellingVariants]);

  async function submit() {
    if (checking || outcome) return;
    setChecking(true);
    const answer = textRef.current;
    let isKnownWord = (_word: string) => true;
    try {
      isKnownWord = await spellChecker.current!;
    } catch {
      setSpellingUnavailable(true);
    }
    const result = scoreWriting(item, answer, config, isKnownWord);
    setOutcome(result);
    setChecking(false);
    onDone?.(result, answer);
  }

  // In a mock the runner keeps the time (it survives a reload) and shows it in the top bar.
  const secondsLeft = useCountdown(seconds, !exam && outcome === null && !checking, () => void submit());

  /** The test has its own clipboard: it only holds text cut or copied inside the response box. */
  function edit(action: 'cut' | 'copy' | 'paste') {
    const area = box.current;
    if (!area) return;
    const { selectionStart: start, selectionEnd: end } = area;
    if (action !== 'paste') clipboard.current = text.slice(start, end);
    if (action === 'cut') setText(text.slice(0, start) + text.slice(end));
    if (action === 'paste') setText(text.slice(0, start) + clipboard.current + text.slice(end));
    area.focus();
  }

  const locked = outcome !== null || checking;
  return (
    <div>
      <p className={styles.instructions}>{INSTRUCTIONS[item.type]}</p>
      {!exam && (
        <p className={styles.timer} role="timer" aria-label="Time remaining">
          Time remaining: {formatClock(secondsLeft)}
        </p>
      )}
      {item.type === 'summarize-written-text' && <p className={styles.passage}>{item.passage}</p>}
      {item.type === 'write-essay' && <p className={styles.question}>{item.prompt}</p>}
      {item.type === 'summarize-spoken-text' && <PromptAudio item={item} prepSeconds={0} allowReplay={!exam} alreadyPlayed={exam?.audioPlayed ?? false} />}

      <textarea
        ref={box}
        className={styles.response}
        aria-label="Your response"
        rows={item.type === 'write-essay' ? 16 : 7}
        value={text}
        disabled={locked}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        onChange={(event) => setText(event.target.value)}
      />
      <div className={styles.toolbar}>
        <button type="button" className={styles.secondary} disabled={locked} onClick={() => edit('cut')}>
          Cut
        </button>
        <button type="button" className={styles.secondary} disabled={locked} onClick={() => edit('copy')}>
          Copy
        </button>
        <button type="button" className={styles.secondary} disabled={locked} onClick={() => edit('paste')}>
          Paste
        </button>
        <span className={styles.wordCount}>Total word count: {countWords(text)}</span>
      </div>

      {!outcome && !exam && (
        <button type="button" className={styles.primary} disabled={checking} onClick={() => void submit()}>
          {checking ? 'Scoring…' : 'Submit'}
        </button>
      )}
      {outcome && (
        <>
          <Result outcome={outcome} />
          {spellingUnavailable && <p className={styles.muted}>The spelling dictionaries could not be loaded, so Spelling was not checked.</p>}
          <details>
            <summary>Model answer and expected points</summary>
            <p className={styles.passage}>{item.modelAnswer}</p>
            <ul>
              {item.contentPoints.map((point) => (
                <li key={point.point}>{point.point}</li>
              ))}
            </ul>
          </details>
          {item.type === 'summarize-spoken-text' && (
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
