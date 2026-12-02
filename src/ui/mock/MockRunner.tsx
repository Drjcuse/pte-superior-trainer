import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Transcript } from '../../asr/protocol.ts';
import { loadItem } from '../../content/load.ts';
import type { ContentItem, ContentTypeId } from '../../content/schemas.ts';
import {
  advance,
  currentSlot,
  deadlineOf,
  enter,
  mayTranscribe,
  positionsToClose,
  resumeAction,
  type MockRun,
} from '../../engine/mock.ts';
import { scoreObjective, scoreSpeaking, scoreWriting, type ObjectiveItem as ObjectiveContent, type ObjectiveResponse, type Outcome, type SpeakingItem as SpeakingContent, type WritingItem as WritingContent } from '../../engine/score.ts';
import { scorePendingSpeech } from '../../engine/speechQueue.ts';
import { loadSpellChecker } from '../../engine/spelling.ts';
import { traitScores } from '../../engine/traits.ts';
import { audioContext } from '../../engine/audio.ts';
import { openMic } from '../../engine/mic.ts';
import { now } from '../../lib/clock.ts';
import { carriedPronunciation } from '../../scoring/index.ts';
import { useConfig } from '../../settings.tsx';
import { itemSpec, testSpec } from '../../spec/index.ts';
import { commitMockAnswers, getMockRun, pronunciationHistory, putMockRun, type Attempt } from '../../storage/db.ts';
import { recordMistakes } from '../../storage/mistakes.ts';
import { formatClock } from '../hooks.ts';
import { emptyResponse, ObjectiveItem } from '../items/ObjectiveItem.tsx';
import { SpeakingItem, type SpeakingHandle } from '../items/SpeakingItem.tsx';
import { WritingItem } from '../items/WritingItem.tsx';
import styles from '../ui.module.css';
import { PersonalIntroduction } from './PersonalIntroduction.tsx';

const SPEAKING = new Set<string>([
  'read-aloud',
  'repeat-sentence',
  'describe-image',
  'retell-lecture',
  'answer-short-question',
  'summarize-group-discussion',
  'respond-to-situation',
]);
const WRITING = new Set<string>(['summarize-written-text', 'write-essay', 'summarize-spoken-text']);

type Answer = Parameters<typeof commitMockAnswers>[1][number];
type Unanswered = NonNullable<Attempt['unanswered']>;

const EMPTY_TRANSCRIPT: Transcript = { text: '', words: [] };

/** Seconds left until an epoch-ms deadline on the app clock, calling `onExpire` once at zero. */
function useDeadline(deadline: number | null, question: number, onExpire: () => void): number | null {
  const [, setTick] = useState(0);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  });
  useEffect(() => {
    if (deadline === null) return;
    let fired = false;
    const timer = window.setInterval(() => {
      setTick((n) => n + 1);
      if (!fired && now() >= deadline) {
        fired = true;
        expire.current();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // Re-armed for every question: a section shares one deadline across its questions.
  }, [deadline, question]);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now()) / 1000));
}

/**
 * A mock exam in progress. One route for the whole run and the position kept only in
 * IndexedDB, so the browser's Back button cannot step back a question; every answer is
 * saved together with the move to the next question.
 */
export function MockRunner({ runId }: { runId: number }) {
  const config = useConfig();
  const [run, setRun] = useState<MockRun | null>(null);
  const [item, setItem] = useState<ContentItem | null>(null);
  /** The question on screen had already started before this page load. */
  const [resumed, setResumed] = useState(false);
  /** The answer saved before a reload, to carry on from. */
  const [initialDraft, setInitialDraft] = useState<unknown>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A run reopened after a reload waits for a click: audio and the microphone need a user gesture. */
  const [paused, setPaused] = useState<MockRun | null>(null);
  const runRef = useRef<MockRun | null>(null);
  const itemRef = useRef<ContentItem | null>(null);
  const draft = useRef<unknown>(undefined);
  const draftTimer = useRef<number | undefined>(undefined);
  const speaking = useRef<SpeakingHandle | null>(null);
  const busyRef = useRef(false);
  const configRef = useRef(config);
  useEffect(() => {
    configRef.current = config;
    runRef.current = run;
    itemRef.current = item;
  });

  /** The attempt for a question that got no answer, scored as the empty response. */
  const unanswered = useCallback(async (source: MockRun, position: number, why: Unanswered): Promise<Answer | null> => {
    const slot = source.slots[position]!;
    if (slot.type === 'personal-introduction') return null;
    const content = await loadItem(slot.type, slot.itemId);
    if (!content) return null;
    const cfg = configRef.current;
    let outcome: Outcome;
    if (SPEAKING.has(content.type)) {
      const carried = carriedPronunciation(await pronunciationHistory(), cfg.carriedPronunciationWindow);
      outcome = scoreSpeaking(content as SpeakingContent, EMPTY_TRANSCRIPT, [], cfg, {}, carried);
    } else if (WRITING.has(content.type)) {
      outcome = scoreWriting(content as WritingContent, '', cfg, () => true);
    } else {
      outcome = scoreObjective(content as ObjectiveContent, emptyResponse(content as ObjectiveContent), cfg);
    }
    return {
      attempt: {
        itemId: slot.itemId,
        type: slot.type,
        mode: 'mock',
        runId,
        position,
        at: new Date().toISOString(),
        response: null,
        score: outcome.score,
        max: outcome.max,
        traits: traitScores(outcome),
        hasRecording: false,
        unanswered: why,
      },
    };
  }, [runId]);

  /** Shows the run's current question, marking it started (saved) before its prompt begins. */
  const show = useCallback(async function show(source: MockRun, firstLoad: boolean): Promise<void> {
    if (source.status !== 'in-progress') {
      window.location.hash = `#/mock/result/${runId}`;
      return;
    }
    if (firstLoad && resumeAction(source) === 'forfeit') {
      // A recording cut off by a reload cannot be resumed or retaken: it counts as unanswered.
      const answer = await unanswered(source, source.position, 'interrupted');
      const next = advance(source, [source.position], new Date().toISOString());
      await commitMockAnswers(next, answer ? [answer] : []);
      return show(next, false);
    }
    const slot = currentSlot(source)!;
    const content = slot.type === 'personal-introduction' ? null : ((await loadItem(slot.type as ContentTypeId, slot.itemId)) ?? null);
    const started = enter(source, now());
    if (started !== source) await putMockRun(started);
    draft.current = started.draft;
    setInitialDraft(started.draft);
    setResumed(source.entered);
    setItem(content);
    setRun(started);
    if (mayTranscribe(started)) void scorePendingSpeech(runId, configRef.current);
  }, [runId, unanswered]);

  useEffect(() => {
    let current = true;
    void getMockRun(runId).then((loaded) => {
      if (!current) return;
      if (!loaded) setError('This mock run does not exist.');
      else if (loaded.status === 'in-progress' && (loaded.entered || loaded.position > 0)) setPaused(loaded);
      else void show(loaded, true).catch((reason: unknown) => setError(String(reason)));
    });
    return () => {
      current = false;
    };
  }, [runId, show]);

  useEffect(() => {
    if (!run || run.status !== 'in-progress') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [run]);

  /** Autosaves the answer so far, so a reload carries on with it. */
  const saveDraft = useCallback((value: unknown) => {
    draft.current = value;
    window.clearTimeout(draftTimer.current);
    const position = runRef.current?.position;
    draftTimer.current = window.setTimeout(() => {
      const latest = runRef.current;
      if (latest && latest.position === position && !busyRef.current) void putMockRun({ ...latest, draft: value });
    }, 400);
  }, []);

  /** Next (or time up): save this answer, close what the clock closed, show the next question. */
  const next = useCallback(async () => {
    const source = runRef.current;
    const content = itemRef.current;
    if (busyRef.current || !source) return;
    const slot = currentSlot(source);
    if (!slot) return;
    busyRef.current = true;
    setBusy(true);
    window.clearTimeout(draftTimer.current);
    try {
      const cfg = configRef.current;
      const at = new Date().toISOString();
      const answers: Answer[] = [];
      const base = { itemId: slot.itemId, type: slot.type, mode: 'mock' as const, runId, position: source.position, at };
      let objective: { content: ObjectiveContent; response: ObjectiveResponse } | null = null;

      if (slot.type === 'personal-introduction') {
        await speaking.current?.finish();
      } else if (content && SPEAKING.has(content.type)) {
        const recording = await speaking.current?.finish();
        if (recording) {
          answers.push({
            attempt: { ...base, response: null, score: null, max: null, hasRecording: true, recordingMs: recording.durationMs, stopReason: recording.stopReason, pauses: recording.pauses },
            recording: { blob: recording.blob, mimeType: recording.mimeType },
          });
        } else {
          const skipped = await unanswered(source, source.position, 'skipped');
          if (skipped) answers.push(skipped);
        }
      } else if (content && WRITING.has(content.type)) {
        const text = typeof draft.current === 'string' ? draft.current : '';
        const isKnownWord = await loadSpellChecker(cfg.spellingVariants).catch(() => () => true);
        const outcome = scoreWriting(content as WritingContent, text, cfg, isKnownWord);
        answers.push({ attempt: { ...base, response: text, score: outcome.score, max: outcome.max, traits: traitScores(outcome), hasRecording: false } });
      } else if (content) {
        const objectiveContent = content as ObjectiveContent;
        const response = (draft.current as ObjectiveResponse | undefined) ?? emptyResponse(objectiveContent);
        const outcome = scoreObjective(objectiveContent, response, cfg);
        objective = { content: objectiveContent, response };
        answers.push({ attempt: { ...base, response, score: outcome.score, max: outcome.max, traits: traitScores(outcome), hasRecording: false } });
      }

      const closing = positionsToClose(source, now());
      for (const position of closing.slice(1)) {
        const rest = await unanswered(source, position, 'time');
        if (rest) answers.push(rest);
      }
      const following = advance(source, closing, at);
      await commitMockAnswers(following, answers);
      if (objective) void recordMistakes(objective.content, objective.response, cfg);
      await show(following, false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [runId, show, unanswered]);

  const deadline = run ? deadlineOf(run) : null;
  const secondsLeft = useDeadline(deadline, run?.position ?? -1, () => void next());

  const objectiveExam = { initial: initialDraft as ObjectiveResponse | undefined, audioPlayed: resumed, onChange: saveDraft };
  const writingExam = { initial: typeof initialDraft === 'string' ? initialDraft : undefined, audioPlayed: resumed, onChange: saveDraft };
  const register = useCallback((handle: SpeakingHandle | null) => {
    speaking.current = handle;
  }, []);
  // Stable, because a recorded item restarts if its exam props change.
  const speakingExam = useMemo(() => ({ register }), [register]);

  if (error) return <p role="alert">{error}</p>;
  if (paused && !run) {
    const cutOff = resumeAction(paused) === 'forfeit';
    return (
      <section className={styles.exam} aria-label="Resume the test">
        <div className={styles.examBody}>
          <h2>The test is ready to continue</h2>
          <p>
            You are at question {paused.position + 1} of {paused.slots.length}. The clock kept running while the page was away.
            {cutOff && ' The recording that was in progress could not be kept: that question counts as unanswered.'}
          </p>
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              // This click unlocks audio playback and the microphone for the rest of the run.
              audioContext();
              void openMic()
                .catch(() => undefined)
                .then(() => show(paused, true))
                .catch((reason: unknown) => setError(String(reason)));
            }}
          >
            Continue the test
          </button>
        </div>
      </section>
    );
  }
  if (!run) return <p>Loading…</p>;
  const slot = currentSlot(run);
  if (!slot) return <p>Finishing…</p>;
  const part = testSpec.parts.find((p) => p.id === slot.part)!;

  let body;
  if (slot.type === 'personal-introduction') body = <PersonalIntroduction register={register} />;
  else if (!item) body = <p role="alert">This question is missing from the content bank. Press Next to skip it.</p>;
  else if (SPEAKING.has(item.type)) body = <SpeakingItem item={item as SpeakingContent} exam={speakingExam} />;
  else if (WRITING.has(item.type)) body = <WritingItem item={item as WritingContent} exam={writingExam} />;
  else body = <ObjectiveItem item={item as ObjectiveContent} exam={objectiveExam} />;

  return (
    <div className={styles.exam}>
      <header className={styles.examBar}>
        <h2>
          {part.name}: {itemSpec(slot.type).name}
        </h2>
        <span>
          Question {run.position + 1} of {run.slots.length}
        </span>
        {secondsLeft !== null && (
          <span role="timer" aria-label="Time remaining">
            Time remaining: {formatClock(secondsLeft)}
          </span>
        )}
      </header>
      <div className={styles.examBody} key={`${run.position}`}>
        {body}
      </div>
      <footer className={styles.examFooter}>
        <span role="status" className={styles.muted}>
          {busy ? 'Saving…' : ''}
        </span>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => void next()}>
          Next
        </button>
      </footer>
    </div>
  );
}
