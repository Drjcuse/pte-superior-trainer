import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import { itemSpec } from '../spec/index.ts';
import { isIOS } from './platform.ts';
import { planSpeaking, secondsByLength, type Phase } from './plan.ts';
import { pickRecordingFormat } from './recorder.ts';
import { runSpeakingItem, type Recording, type RunnerDeps, type RunStatus } from './runner.ts';
import { SilenceDetector } from './silence.ts';

const kinds = (phases: Phase[]) => phases.map((p) => p.kind);
const plan = (id: Parameters<typeof itemSpec>[0], facts = { words: 0, hasAudio: true }, config = defaultConfig) =>
  planSpeaking(itemSpec(id), facts, config);

describe('speaking item plan', () => {
  it('Read Aloud: preparation and recording time grow with the passage, then a tone', () => {
    expect(plan('read-aloud', { words: 60, hasAudio: false })).toEqual([
      { kind: 'countdown', seconds: 40 },
      { kind: 'tone' },
      { kind: 'record', maxSeconds: 40, silenceCutoffSeconds: 3 },
    ]);
    expect(plan('read-aloud', { words: 30, hasAudio: false })[0]).toEqual({ kind: 'countdown', seconds: 35 });
    expect(secondsByLength(0, 60, { min: 30, max: 40 })).toBe(30);
    expect(secondsByLength(90, 60, { min: 30, max: 40 })).toBe(40);
  });

  it('Repeat Sentence: lead-in, audio once, tone, 15 s', () => {
    expect(plan('repeat-sentence')).toEqual([
      { kind: 'countdown', seconds: 3 },
      { kind: 'audio' },
      { kind: 'tone' },
      { kind: 'record', maxSeconds: 15, silenceCutoffSeconds: 3 },
    ]);
  });

  it('Answer Short Question has no tone', () => {
    expect(kinds(plan('answer-short-question'))).toEqual(['countdown', 'audio', 'record']);
    expect(plan('answer-short-question').at(-1)).toEqual({ kind: 'record', maxSeconds: 10, silenceCutoffSeconds: 3 });
  });

  it('Describe Image and Personal Introduction: 25 s preparation from screen load', () => {
    expect(plan('describe-image', { words: 0, hasAudio: false })).toEqual([
      { kind: 'countdown', seconds: 25 },
      { kind: 'tone' },
      { kind: 'record', maxSeconds: 40, silenceCutoffSeconds: 3 },
    ]);
    expect(plan('personal-introduction', { words: 0, hasAudio: false }).at(-1)).toMatchObject({ maxSeconds: 30 });
  });

  it('Re-tell Lecture: 10 s preparation after the audio ends', () => {
    expect(plan('retell-lecture')).toEqual([
      { kind: 'countdown', seconds: 3 },
      { kind: 'audio' },
      { kind: 'countdown', seconds: 10 },
      { kind: 'tone' },
      { kind: 'record', maxSeconds: 40, silenceCutoffSeconds: 3 },
    ]);
  });

  it('silence cutoff on the two new items follows the settings', () => {
    expect(plan('summarize-group-discussion').at(-1)).toEqual({ kind: 'record', maxSeconds: 120, silenceCutoffSeconds: 3 });
    const off = { ...defaultConfig, silenceCutoffOnSgd: false, silenceCutoffOnRts: false };
    expect(plan('summarize-group-discussion', undefined, off).at(-1)).toMatchObject({ silenceCutoffSeconds: null });
    expect(plan('respond-to-situation', undefined, off).at(-1)).toMatchObject({ silenceCutoffSeconds: null });
    expect(plan('repeat-sentence', undefined, off).at(-1)).toMatchObject({ silenceCutoffSeconds: 3 });
  });

  it('Respond to a Situation: think time after the audio by default, from screen load when set', () => {
    expect(kinds(plan('respond-to-situation'))).toEqual(['countdown', 'audio', 'countdown', 'tone', 'record']);
    const onLoad = plan('respond-to-situation', undefined, { ...defaultConfig, rtsPrepStarts: 'on-load' });
    expect(onLoad.slice(0, 2)).toEqual([{ kind: 'audio', alongsideSeconds: 10 }, { kind: 'tone' }]);
  });

  it('skips the lead-in when it is set to 0 and rejects items that are not recorded', () => {
    expect(kinds(plan('repeat-sentence', undefined, { ...defaultConfig, audioLeadInSeconds: 0 }))).toEqual(['audio', 'tone', 'record']);
    expect(() => plan('write-essay')).toThrow('not a recorded item');
  });
});

describe('silence detector', () => {
  const config = { thresholdRatio: 3, minThresholdRms: 0.01, minSpeechMs: 150 };
  /** Feeds frames every 50 ms from `from` to `to` and returns the first stop event. */
  function feed(detector: SilenceDetector, rms: number, from: number, to: number) {
    for (let t = from; t <= to; t += 50) {
      const event = detector.frame(rms, t);
      if (event.startsWith('stop')) return { event, at: t };
    }
    return null;
  }

  it('sets the threshold from the measured room noise, not a fixed level', () => {
    const quiet = new SilenceDetector(config, 3000);
    [0.004, 0.005, 0.006].forEach((rms) => quiet.calibrate(rms));
    expect(quiet.threshold).toBeCloseTo(0.015);
    const noisy = new SilenceDetector(config, 3000);
    [0.04, 0.05, 0.06].forEach((rms) => noisy.calibrate(rms));
    expect(noisy.threshold).toBeCloseTo(0.15);
  });

  it('ignores a one-off loud frame during calibration and has a minimum threshold', () => {
    const detector = new SilenceDetector(config, 3000);
    [0.005, 0.005, 0.9, 0.005, 0.005].forEach((rms) => detector.calibrate(rms));
    expect(detector.noiseFloor).toBe(0.005);
    expect(new SilenceDetector(config, 3000).threshold).toBe(0.01);
  });

  it('stops after 3 s when no speech starts', () => {
    const detector = new SilenceDetector(config, 3000);
    detector.start(0);
    expect(feed(detector, 0.002, 0, 5000)).toEqual({ event: 'stop-no-speech', at: 3000 });
  });

  it('stops 3 s after speech ends', () => {
    const detector = new SilenceDetector(config, 3000);
    detector.start(0);
    expect(feed(detector, 0.2, 0, 2000)).toBeNull();
    expect(detector.hasSpoken).toBe(true);
    expect(feed(detector, 0.002, 2050, 9000)).toEqual({ event: 'stop-silence', at: 5000 });
  });

  it('does not count room noise in a loud room as speech', () => {
    const detector = new SilenceDetector(config, 3000);
    [0.05, 0.05, 0.05].forEach((rms) => detector.calibrate(rms));
    detector.start(0);
    expect(feed(detector, 0.06, 0, 5000)).toEqual({ event: 'stop-no-speech', at: 3000 });
  });

  it('needs sound to last the minimum speech time, which is a setting', () => {
    const click = (minSpeechMs: number) => {
      const detector = new SilenceDetector({ ...config, minSpeechMs }, 3000);
      detector.start(0);
      detector.frame(0.5, 0);
      detector.frame(0.5, 100);
      detector.frame(0.002, 150);
      return detector.hasSpoken;
    };
    expect(click(150)).toBe(false);
    expect(click(100)).toBe(true);
  });

  it('never stops for silence when the cutoff is off', () => {
    const detector = new SilenceDetector(config, null);
    detector.start(0);
    expect(feed(detector, 0.002, 0, 20000)).toBeNull();
  });
});

describe('recording format', () => {
  it('prefers Opus in WebM, falls back to MP4 on Safari, then to the browser default', () => {
    expect(pickRecordingFormat(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecordingFormat((type) => type.startsWith('audio/mp4'))).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(pickRecordingFormat(() => false)).toBeNull();
  });
});

describe('speaking item run', () => {
  const recording: Recording = { blob: new Blob(['x']), mimeType: 'audio/webm', durationMs: 1200, stopReason: 'silence', pauses: [] };
  function fakeDeps(log: string[]): RunnerDeps {
    return {
      countdown: async (seconds, onTick) => {
        log.push(`countdown ${seconds}`);
        onTick(seconds);
      },
      playAudio: async () => void log.push('audio'),
      playTone: async () => void log.push('tone'),
      record: async (limits, onProgress) => {
        log.push(`record ${limits.maxSeconds}`);
        onProgress(500);
        return recording;
      },
    };
  }

  it('runs the phases in order, once each, and ends Completed', async () => {
    const log: string[] = [];
    const statuses: RunStatus[] = [];
    const result = await runSpeakingItem(plan('retell-lecture'), fakeDeps(log), (s) => statuses.push(s), new AbortController().signal);
    expect(log).toEqual(['countdown 3', 'audio', 'countdown 10', 'tone', 'record 40']);
    expect(statuses.map((s) => s.phase)).toEqual(['countdown', 'audio', 'countdown', 'tone', 'recording', 'recording', 'completed']);
    expect(result).toBe(recording);
  });

  it('runs the countdown alongside the audio when think time starts at screen load', async () => {
    const log: string[] = [];
    const phases = plan('respond-to-situation', undefined, { ...defaultConfig, rtsPrepStarts: 'on-load' });
    await runSpeakingItem(phases, fakeDeps(log), () => {}, new AbortController().signal);
    expect(log).toEqual(['audio', 'countdown 10', 'tone', 'record 40']);
  });

  it('stops at once when the user leaves the item', async () => {
    const controller = new AbortController();
    const log: string[] = [];
    const deps = fakeDeps(log);
    deps.playAudio = async () => controller.abort();
    await expect(runSpeakingItem(plan('repeat-sentence'), deps, () => {}, controller.signal)).rejects.toThrow(/abort/i);
    expect(log).toEqual(['countdown 3']);
  });

  it('refuses a plan with no recording', async () => {
    await expect(runSpeakingItem([{ kind: 'tone' }], fakeDeps([]), () => {}, new AbortController().signal)).rejects.toThrow('no recording');
  });
});

describe('iOS detection', () => {
  const device = (userAgent: string, maxTouchPoints = 0) => ({ userAgent, maxTouchPoints });

  it('recognises iPhone and iPad, including an iPad that reports itself as a Mac', () => {
    expect(isIOS(device('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5))).toBe(true);
    expect(isIOS(device('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 5))).toBe(true);
    expect(isIOS(device('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari', 5))).toBe(true);
  });

  it('does not flag a Mac laptop, Windows or Android', () => {
    expect(isIOS(device('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari', 0))).toBe(false);
    expect(isIOS(device('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140', 10))).toBe(false);
    expect(isIOS(device('Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile', 5))).toBe(false);
  });
});
