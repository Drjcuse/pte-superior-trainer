# PTE Superior Trainer

A static web app for practising every PTE Academic item type (the format used since 7 August 2025): drills with instant feedback, five full timed mock exams, a strategy coach, and analytics that point at the weakest items. Target: Superior, Listening 69 · Reading 70 · Writing 85 · Speaking 88.

**Live:** https://drjcuse.github.io/pte-superior-trainer/

Not affiliated with Pearson. Scores are estimates, not PTE scores. Every passage, recording, chart and question is original; there is no Pearson or "prediction" content in this repo.

- No backend: everything runs in the browser and is stored on the device (IndexedDB).
- Works offline after the first visit. Listening audio and the speech recogniser are cached the first time they are used.
- Speech is transcribed in the browser by Whisper (transformers.js). Pronunciation and Oral Fluency are labelled estimates; Pearson's speech engine cannot be reproduced.

## For Monika

### Device and headset

- **Chrome on a laptop**, with a **headset microphone**. Safari on a Mac or iPhone works too.
- Microphone to the **side of your face, a few centimetres away**, not in front of your mouth. Speak at phone-call volume.
- A quiet room. The recorder measures the room's noise during each countdown, so do not talk then.
- The first time a spoken answer is scored, the app downloads the speech recogniser (about 80 MB) and keeps it. Do that first session on Wi-Fi.
- When the browser asks for the microphone, choose **Allow**.

### First session (about 45 minutes)

1. Open the app and go to **Coach**. Read the mic technique and the screens for Repeat Sentence, Read Aloud and Write from Dictation.
2. **Practice → Read Aloud → Drill.** Do three items. The first one downloads the recogniser; after that each answer is scored in a few seconds. Read "Why you lost points" under each score.
3. Drill **Repeat Sentence** (10 items) and **Write from Dictation** (10 items).
4. Go to **Plan**: enter your planned start date and your test date. The plan shows when to take each Pearson Scored Practice Test.
5. Go to **History → Export data (JSON)** and save the file somewhere safe (cloud drive or email to yourself).

### Daily drill routine (about 60–75 minutes)

Speaking and Writing are the gap, so they get most of the time. This routine follows the research report's leverage ranking; it is a suggestion, not a Pearson prescription.

| Block | What | Why |
|---|---|---|
| 15 min | Repeat Sentence, 15–20 items | Counts for Speaking and Listening; trains fluency without restarts |
| 10 min | Read Aloud, 5 items | Pronunciation and fluency carry most of the Speaking score |
| 15 min | Write from Dictation, 15–20 items, then the **Mistake notebook** (Analytics → Open the notebook) | Counts for Listening and Writing; spelling decides it |
| 10 min | Highlight Incorrect Words and the two Reading fill-in-the-blanks | Listening and Reading points that are quick to win |
| 15 min | **One** open task, rotating day by day: Describe Image, Re-tell Lecture, Summarize Group Discussion, Respond to a Situation | Read the content checklist after each; tick anything the recogniser misheard |
| 2–3× a week | A Write Essay (20 min) or a Summarize Written Text + Summarize Spoken Text | Form rules are hard gates: check the word count every time |

Each day, open **Analytics → Weakest 5** and give a few extra minutes to whatever sits at the top. Its "Drill" links go straight there.

### Mock exam cadence

There are **five** full mocks (Mock exams). Each takes about two hours, with no pause and no going back, exactly like the test. Each mock's questions are kept out of the drills, so a first attempt is always unseen. Retaking a mock flatters the estimate.

- **Week 1:** Mock 1, then Pearson Scored Practice Test 1 (the "start" checkpoint) within the following days. Enter the official scores in **Plan**.
- **Midpoint:** Mock 2 and Mock 3 spread over the first half; Mock 3 within 14 days before Scored Practice Test 2. Enter the scores.
- **Final week:** Mock 4 about ten days out, Scored Practice Test 3 in the final week, Mock 5 as a last rehearsal two or three days before the test.

An app mock finished up to 14 days before a Scored Practice Test is paired with it, and the difference becomes a per-skill **calibration** you can switch on in the results screen. That makes the app's estimates track Pearson's real scores more closely. Pearson's three Scored Practice Tests (about USD 36 each) are the only mocks scored by the real engine.

If the page reloads during a mock, it carries on at the same question after you press **Continue the test**. A recording that was cut off counts as unanswered.

### Backing up

The browser can clear the app's storage (for example when the disk is nearly full, or in a private window). **Export a backup every week**: History → **Export data (JSON)**. The app shows a reminder after seven days without one.

To restore, or to move to another device: History → **Import a backup**. Importing never duplicates anything already there. Recordings are not in backups, so imported answers cannot be played back, but their scores and the mistake notebook come across.

## Run locally

Needs Node 22+ and pnpm 12 (use pnpm, not npm).

```sh
pnpm install
pnpm dev                 # http://localhost:5173/pte-superior-trainer/
```

Checks (CI runs all of these):

```sh
pnpm lint
pnpm typecheck
pnpm test                # Vitest, with 100% coverage required on src/scoring
pnpm build               # validates content/ first, then builds dist/
pnpm exec playwright install chromium webkit
pnpm e2e                 # Playwright on Chromium and WebKit against the built app
pnpm e2e:whisper         # optional: real speech recognition (downloads the model)
```

The end-to-end suite runs a complete mock exam on Chromium in about 1.5 minutes. It uses test-only switches kept in `localStorage` (see `src/lib/testFlags.ts`): `clock=40` makes every timer and prompt 40 times faster, and `fake-asr` scores speech from a fixed transcript instead of downloading Whisper. WebKit has no fake microphone, so recording tests run on Chromium only.

Content:

```sh
pnpm validate:content    # Zod schemas and duplicate checks for content/
pnpm content:report      # item counts per type against the targets
```

`content/mocks.json` fixes which items belong to the five mocks. Do not rebuild it once the app is in use (`pnpm content:reserve-mocks --force`): items already drilled could move into a mock.

## Regenerate audio and re-run the Whisper clip audit

Listening audio is pre-generated MP3 in `public/audio/`, made with [Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0, run as a separate tool). Voices and their licences are in `public/audio/CREDITS.md`. Any item without an MP3 falls back to the browser's speech synthesis.

Needs [uv](https://docs.astral.sh/uv/) and ffmpeg with libmp3lame. Python dependencies install automatically from each script's header.

```sh
uv run scripts/generate-audio.py                                   # every item with audio
uv run scripts/generate-audio.py --types repeat-sentence,write-from-dictation
```

The generator skips items whose script, voice and speed have not changed and whose MP3 exists, so it can run in batches. It downloads each voice model once (60–115 MB, checked against a pinned SHA-256) and rewrites `public/audio/manifest.json`. A full run takes about 35 minutes on a desktop CPU.

Then audit the files that will ship. Piper is random, so a regenerated clip can come out blurred:

```sh
uv run scripts/audit-audio.py                                      # WFD, RS, ASQ, L-FIB, HIW with Whisper medium.en
uv run scripts/audit-audio.py --types write-from-dictation --out audit.json
uv run scripts/audit-audio.py --ids wfd-006,rs-120 --model small.en
```

The audit checks:

- **Write from Dictation, Repeat Sentence, Answer Short Question:** every word.
- **Listening fill-in-the-blanks:** every gap word.
- **Highlight Incorrect Words:** every word the speaker says in place of a wrong on-screen word.

Spelling variants (colour/color) and digits are reported as harmless. The script exits 1 if anything is flagged. For a flagged item:

1. Re-roll it in the same voice: delete its MP3 and run the generator again with `--types <type>`.
2. If it is still blurred, change its `voice` in `content/`. A few words are misheard whatever the voice: a "re-" verb right after a noun ("flowers relocated" heard as "were located"). Reword those.
3. Audit that item again (`--ids`), then commit the MP3s and the manifest together.

The Whisper medium.en model (about 1.5 GB) downloads once. Use `--model small.en` for a quicker but less strict pass.

## Deploy

GitHub Actions (`.github/workflows/deploy.yml`) runs lint, typecheck, unit tests, the build and the Playwright suite on every push and pull request. Pushes to `main` that pass are deployed to GitHub Pages.

- One-time repository setting: **Settings → Pages → Source: GitHub Actions**.
- The app is served under `/pte-superior-trainer/` (`base` in `vite.config.ts`). Change it there if the repository is renamed.
- The service worker precaches only the app shell. MP3s and the speech model are cached the first time they are used, so a deploy does not force a large download.

## Project layout

| Path | What |
|---|---|
| `src/spec/items.json` | The 22 scored item types plus Personal Introduction: counts, timings, traits, zero rules |
| `src/config.ts` | Every rule Pearson has not confirmed, as a setting (also in the Settings screen) |
| `src/scoring/` | Pure scoring functions, 100% unit-test coverage |
| `src/engine/` | Speaking state machine, recorder, silence detector, mock-run logic (`mock.ts`) |
| `src/analytics/` | Error log, weakest items, calibration, mistake notebook schedule |
| `src/coach/coach.ts` | Strategy coach content, sourced from `docs/pte-research-report.md` |
| `content/` | The item bank (see `content/README.md`) and `mocks.json` |
| `scripts/` | Content validation, mock reservation, audio generation and audit |
| `docs/` | The research report and the build brief |

## How scores are estimated

- **Objective items** (multiple choice, fill-in-the-blanks, re-order, Write from Dictation): the official rule, applied exactly.
- **Writing:** Form uses the official word-count and sentence rules. Content, grammar and vocabulary are heuristic estimates.
- **Speaking:** a Whisper transcript is aligned with the expected text. Oral Fluency comes from pauses, repeats and restarts; Pronunciation from the words recognised. Both are labelled estimates. The open tasks use a content checklist you can correct by hand.
- **Skill estimates (10–90):** each answer becomes a share of its own maximum, and answers are averaged equally within each skill (an answer that counts for two skills counts in both). Settings can switch to raw-point pooling for comparison. Pearson's scaling is unpublished, so every skill estimate is labelled heuristic, and calibrated or uncalibrated.
