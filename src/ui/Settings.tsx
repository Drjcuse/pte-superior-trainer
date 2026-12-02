import { useSyncExternalStore, type ReactNode } from 'react';
import { asrDiagnostics, onAsrDiagnostics } from '../asr/client.ts';
import type { SpellingVariant } from '../config.ts';
import { useSettings } from '../settings.tsx';
import styles from './ui.module.css';

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className={styles.setting}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function NumberField(props: { label: string; value: number; min: number; max: number; step: number; onChange(value: number): void }) {
  const { label, value, onChange, ...limits } = props;
  return (
    <label className={styles.setting}>
      <span>{label}</span>
      <input
        type="number"
        value={value}
        {...limits}
        onChange={(event) => {
          const next = event.target.valueAsNumber;
          if (Number.isFinite(next) && next >= limits.min && next <= limits.max) onChange(next);
        }}
      />
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className={styles.group}>
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

/** What the speech recogniser actually loaded this session: backend, model and load time. */
function AsrDiagnosticsLine() {
  const loaded = useSyncExternalStore(onAsrDiagnostics, asrDiagnostics);
  return (
    <p className={styles.muted} data-testid="asr-diagnostics">
      Diagnostics:{' '}
      {loaded
        ? `${loaded.device === 'webgpu' ? 'WebGPU' : 'WASM'} · ${loaded.modelId} · loaded in ${(loaded.loadMs / 1000).toFixed(1)} s`
        : 'the recogniser has not loaded in this session yet (it loads on the first spoken answer).'}
    </p>
  );
}

/** The rules Pearson has not confirmed, and the detector thresholds, as editable settings. */
export function Settings() {
  const { config, update, reset } = useSettings();
  const variants: SpellingVariant[] = ['en-AU', 'en-GB', 'en-US'];
  return (
    <>
      <h2>Settings</h2>
      <p className={styles.muted}>These are rules Pearson has not published or confirmed. The defaults follow the research; change one only if you learn better.</p>

      <Group title="Speaking">
        <Check label="End the recording after 3 s of silence on Summarize Group Discussion" checked={config.silenceCutoffOnSgd} onChange={(v) => update({ silenceCutoffOnSgd: v })} />
        <Check label="End the recording after 3 s of silence on Respond to a Situation" checked={config.silenceCutoffOnRts} onChange={(v) => update({ silenceCutoffOnRts: v })} />
        <label className={styles.setting}>
          <span>Respond to a Situation: the 10 s think time starts</span>
          <select value={config.rtsPrepStarts} onChange={(event) => update({ rtsPrepStarts: event.target.value as typeof config.rtsPrepStarts })}>
            <option value="after-audio">after the audio ends</option>
            <option value="on-load">when the screen loads</option>
          </select>
        </label>
        <label className={styles.setting}>
          <span>Read Aloud content maximum</span>
          <select
            value={config.readAloudContentMax.kind}
            onChange={(event) => update({ readAloudContentMax: event.target.value === 'fixed' ? { kind: 'fixed', max: 5 } : { kind: 'words-in-passage' } })}
          >
            <option value="words-in-passage">one point per word in the passage</option>
            <option value="fixed">a fixed maximum</option>
          </select>
        </label>
        {config.readAloudContentMax.kind === 'fixed' && (
          <NumberField label="Fixed Read Aloud maximum" value={config.readAloudContentMax.max} min={1} max={60} step={1} onChange={(max) => update({ readAloudContentMax: { kind: 'fixed', max } })} />
        )}
        <NumberField
          label="Repeat Sentence: Content 0 below this share of the words"
          value={config.repeatSentenceZeroBelowShare}
          min={0}
          max={0.5}
          step={0.05}
          onChange={(v) => update({ repeatSentenceZeroBelowShare: v })}
        />
        <NumberField label="Pause before prompt audio (seconds)" value={config.audioLeadInSeconds} min={0} max={10} step={1} onChange={(v) => update({ audioLeadInSeconds: v })} />
      </Group>

      <Group title="Speech recogniser and fluency">
        <label className={styles.setting}>
          <span>Speech recogniser</span>
          <select value={config.asrModel} onChange={(event) => update({ asrModel: event.target.value as typeof config.asrModel })}>
            <option value="base.en">Whisper base (more accurate, about 80 MB)</option>
            <option value="tiny.en">Whisper tiny (faster, about 40 MB)</option>
          </select>
        </label>
        <AsrDiagnosticsLine />
        <NumberField
          label="Pronunciation on Describe Image, Re-tell Lecture, Summarize Group Discussion and Respond to a Situation: mean of the last N Read Aloud / Repeat Sentence estimates"
          value={config.carriedPronunciationWindow}
          min={1}
          max={50}
          step={1}
          onChange={(v) => update({ carriedPronunciationWindow: v })}
        />
        <NumberField label="Target pace from (words per minute)" value={config.fluency.wpmMin} min={60} max={200} step={5} onChange={(v) => update({ fluency: { ...config.fluency, wpmMin: v } })} />
        <NumberField label="Target pace to (words per minute)" value={config.fluency.wpmMax} min={100} max={260} step={5} onChange={(v) => update({ fluency: { ...config.fluency, wpmMax: v } })} />
        <NumberField label="A pause inside a phrase counts as a hesitation after (seconds)" value={config.fluency.pauseSeconds} min={0.2} max={2} step={0.1} onChange={(v) => update({ fluency: { ...config.fluency, pauseSeconds: v } })} />
      </Group>

      <Group title="Silence detector">
        <NumberField label="Speech is this many times louder than the room noise" value={config.silence.thresholdRatio} min={1.5} max={10} step={0.5} onChange={(v) => update({ silence: { ...config.silence, thresholdRatio: v } })} />
        <NumberField label="Lowest speech level in a very quiet room (0-1)" value={config.silence.minThresholdRms} min={0.001} max={0.2} step={0.001} onChange={(v) => update({ silence: { ...config.silence, minThresholdRms: v } })} />
        <NumberField label="Shortest sound that counts as speech (ms)" value={config.silence.minSpeechMs} min={50} max={1000} step={50} onChange={(v) => update({ silence: { ...config.silence, minSpeechMs: v } })} />
      </Group>

      <Group title="Skill estimates">
        <label className={styles.setting}>
          <span>Combine items into a skill estimate by</span>
          <select value={config.skillPooling} onChange={(event) => update({ skillPooling: event.target.value as typeof config.skillPooling })}>
            <option value="item-mean">averaging every item equally (each as a share of its own maximum)</option>
            <option value="raw-points">pooling raw points (long items such as Read Aloud dominate; for comparison)</option>
          </select>
        </label>
      </Group>

      <Group title="Typed answers">
        <Check label="Write from Dictation: words must be in the original order" checked={config.wfdOrderSensitive} onChange={(v) => update({ wfdOrderSensitive: v })} />
        <Check label="Capital letters must match" checked={config.typedAnswersCaseSensitive} onChange={(v) => update({ typedAnswersCaseSensitive: v })} />
        <Check label="Punctuation must match" checked={config.typedAnswersPunctuationSensitive} onChange={(v) => update({ typedAnswersPunctuationSensitive: v })} />
      </Group>

      <Group title="Spelling accepted as correct">
        {variants.map((variant) => (
          <Check key={variant} label={variant} checked={config.spellingVariants[variant]} onChange={(v) => update({ spellingVariants: { ...config.spellingVariants, [variant]: v } })} />
        ))}
      </Group>

      <p className={styles.muted}>
        Listening audio: synthetic voices made with Piper from public-domain, CC0 and CC BY 4.0 data (CSTR VCTK Corpus, University of
        Edinburgh). <a href={`${import.meta.env.BASE_URL}audio/CREDITS.md`}>Voices and licences</a>.
      </p>

      <button type="button" className={styles.secondary} onClick={reset}>
        Reset to defaults
      </button>
    </>
  );
}
