import { expect, test, type Page } from '@playwright/test';

/**
 * One full mock exam, start to finish, on Chromium with the fake microphone. The clock
 * runs 40x faster (test-only "clock=40" flag): every countdown, recording limit, section
 * timer and prompt is compressed. "fake-asr" scores spoken answers from a fixed transcript
 * so the test needs no speech-recognition download.
 */
const FACTOR = 40;
const FORBIDDEN = /^(Back|Previous|Replay|Check answer|Skip the wait|Finish recording|Report this item|Try again|Submit)$/;

async function counter(page: Page): Promise<{ n: number; of: number }> {
  const text = (await page.getByText(/^Question \d+ of \d+$/).textContent())!;
  const [, n, of] = text.match(/Question (\d+) of (\d+)/)!;
  return { n: Number(n), of: Number(of) };
}

async function heading(page: Page): Promise<string> {
  return (await page.getByRole('heading', { level: 2 }).textContent()) ?? '';
}

/** Waits until a recorded question is recording (or already done), as a candidate would. */
async function waitForRecording(page: Page) {
  await expect(page.getByText(/Current status: (Recording|Completed)/)).toBeVisible({ timeout: 30_000 });
}

async function next(page: Page) {
  const before = await counter(page);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(async () => {
    if (page.url().includes('#/mock/result/')) return;
    expect((await counter(page)).n).toBeGreaterThan(before.n);
  }).toPass({ timeout: 30_000 });
}

// Real browsers start audio and the microphone only after a click; enforce that here too.
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=user-gesture-required'] },
});

/** After a reload the run waits for a click (which unlocks audio and the microphone). */
async function continueAfterReload(page: Page) {
  await page.getByRole('button', { name: 'Continue the test' }).click();
}

test('a full mock runs start to finish under exam rules, survives reloads, and reports L/R/W/S against 69/70/85/88 @microphone', async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript((factor) => {
    localStorage.setItem('pte-superior-trainer.test', `id-order,fake-asr,clock=${factor}`);
    // Headless Chromium has no speech voices; prompts without an MP3 end at once.
    window.speechSynthesis.speak = (utterance) => void setTimeout(() => utterance.dispatchEvent(new Event('end')), 20);
  }, FACTOR);
  // The run warns before unloading; the test means to reload.
  page.on('dialog', (dialog) => void dialog.accept());

  await page.goto('./#/mock');
  await page.getByRole('button', { name: 'Start Mock 1' }).click();
  await expect(page).toHaveURL(/#\/mock\/run\/\d+$/);
  const runUrl = page.url();

  const { of } = await counter(page);
  // 70 scored questions plus the Personal Introduction: inside the real test's 65–75.
  expect(of).toBeGreaterThanOrEqual(65);
  expect(of).toBeLessThanOrEqual(75);
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);

  let reloadedDuringRecording = false;
  let reloadedWithDraft = false;
  let waitedOutReading = false;

  while (!page.url().includes('#/mock/result/')) {
    await expect(page.getByRole('button', { name: FORBIDDEN })).toHaveCount(0);
    const title = await heading(page);
    const { n } = await counter(page);

    if (await page.getByText(/Current status:/).isVisible()) {
      await waitForRecording(page);
      // Reload once in the middle of a recording: that question is forfeited, never retaken.
      if (!reloadedDuringRecording && title.includes('Repeat Sentence')) {
        reloadedDuringRecording = true;
        await page.reload();
        await expect(page.getByText('could not be kept')).toBeVisible();
        await continueAfterReload(page);
        await expect(page.getByText(`Question ${n + 1} of ${of}`)).toBeVisible({ timeout: 30_000 });
        // The next recorded question still runs to Recording after the reload.
        await waitForRecording(page);
        continue;
      }
    } else if (title.includes('Multiple Choice, Multiple Answers (Reading)') && !reloadedWithDraft) {
      // Reload mid-question: the same question comes back with the answer so far, no going back.
      reloadedWithDraft = true;
      const first = page.getByRole('checkbox').first();
      await first.check();
      await page.waitForTimeout(800);
      await page.reload();
      await continueAfterReload(page);
      await expect(page.getByText(`Question ${n} of ${of}`)).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('checkbox').first()).toBeChecked();
    } else if (title.includes('Re-order Paragraphs') && !waitedOutReading) {
      // Let the shared Reading timer run out: the rest of Reading closes unanswered.
      waitedOutReading = true;
      const timer = page.getByRole('timer', { name: 'Time remaining' });
      await expect(timer).toBeVisible();
      await expect(page.getByRole('heading', { level: 2 })).toContainText('Part 3: Listening', { timeout: 120_000 });
      continue;
    } else if (await page.getByLabel('Your response').isVisible()) {
      await page.getByLabel('Your response').fill('Researchers argue that the evidence, although incomplete, supports gradual reform rather than sudden change.');
    } else if (await page.getByLabel('Your sentence').isVisible()) {
      await page.getByLabel('Your sentence').fill('wrong words typed here');
    }
    await next(page);
  }

  expect(reloadedDuringRecording && reloadedWithDraft && waitedOutReading).toBe(true);
  // Every Write from Dictation was answered, not closed by the clock.
  await expect(page.getByText(/Write from Dictation: time ran out/)).toHaveCount(0);

  // Results: every skill estimated, against the Superior targets, every estimate labelled.
  const skills = page.getByRole('table', { name: 'Skill estimates' });
  await expect(page.getByText(/Transcribing your spoken answers/)).toHaveCount(0, { timeout: 60_000 });
  for (const [skill, target] of [['Listening', 69], ['Reading', 70], ['Writing', 85], ['Speaking', 88]] as const) {
    const row = skills.getByRole('row', { name: new RegExp(`^${skill}`) });
    await expect(row.getByRole('cell').nth(0)).toHaveText(/^\d{2}$/);
    await expect(row.getByRole('cell').nth(1)).toHaveText(String(target));
    await expect(row).toContainText('heuristic estimate, uncalibrated');
  }
  await page.getByLabel('Compare with').selectOption('proficient');
  await expect(skills.getByRole('row', { name: /^Speaking/ }).getByRole('cell').nth(1)).toHaveText('76');
  await page.getByLabel('Compare with').selectOption('superior');

  await expect(page.getByRole('table', { name: 'Item types' })).toContainText('official rule');
  await expect(page.getByRole('table', { name: 'Item types' })).toContainText('estimate (from speech recognition)');
  await expect(page.getByRole('table', { name: 'Points lost' })).toBeVisible();
  await expect(page.getByText('the page reloaded during the recording (scored 0)')).toBeVisible();
  await expect(page.getByText('time ran out (scored 0)').first()).toBeVisible();

  // The finished run cannot be re-entered: its URL leads back to the results.
  await page.goto(runUrl);
  await expect(page).toHaveURL(/#\/mock\/result\/\d+$/);

  // The wrong dictation answers are in the mistake notebook, due today.
  await page.goto('./#/notebook');
  await expect(page.getByRole('table', { name: 'Notebook' })).toContainText('wrong');
  await page.getByLabel('The missing word').fill('nonsense');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText(/It comes back tomorrow/)).toBeVisible();

  // Analytics: the trend has a point for this mock.
  await page.goto('./#/analytics');
  await expect(page.getByRole('img', { name: /Speaking estimate by mock: #1 \d+/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Weakest 5' }).getByRole('listitem')).toHaveCount(5);
});

test('a backup can be exported and imported without duplicating anything', async ({ page }) => {
  await page.goto('./#/drill/mc-single-reading');
  await page.getByRole('radio').first().check();
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByText('Attempt saved.')).toBeVisible();

  await page.goto('./#/history');
  await expect(page.getByRole('note')).toContainText('not backed up');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export data (JSON)' }).click();
  const file = await (await download).path();
  await page.reload();
  await expect(page.getByRole('note')).toHaveCount(0);

  await page.getByLabel('Import a backup (JSON)').setInputFiles(file);
  await expect(page.getByRole('status').filter({ hasText: 'Imported' })).toContainText('Imported 0 attempts');
  await expect(page.getByRole('status').filter({ hasText: 'Imported' })).toContainText('1 already here were skipped');

  await page.getByLabel('Import a backup (JSON)').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}') });
  await expect(page.getByRole('status').filter({ hasText: 'Nothing was imported' })).toContainText('not a PTE Superior Trainer backup');
});
