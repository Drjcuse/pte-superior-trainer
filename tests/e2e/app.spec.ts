import { expect, test } from '@playwright/test';

test('works offline after the first load', async ({ page, context, baseURL }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  const manifest = await (await page.request.get(`${baseURL}manifest.webmanifest`)).json();
  expect(manifest.name).toBe('PTE Superior Trainer');
  expect(manifest.icons.length).toBeGreaterThan(0);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('contentinfo')).toContainText('Not affiliated with Pearson');
  await expect(page.getByRole('link', { name: 'Drill Read Aloud' })).toBeVisible();
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state)).toBe('activated');
});

test('multiple choice: a wrong option cancels a correct one', async ({ page }) => {
  await page.goto('./#/drill/mc-multiple-reading');
  await page.getByLabel('Prescribing antibiotics for illnesses caused by viruses').check();
  await page.getByLabel('Giving antibiotics to healthy farm animals').check();
  await page.getByLabel('Patients refusing to take prescribed antibiotics').check();
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByLabel('Result')).toContainText('Score: 1 / 3');
  await expect(page.getByLabel('Result')).toContainText('each wrong option cancels a correct one');
  await expect(page.getByText('Attempt saved.')).toBeVisible();
});

test('re-order paragraphs with the arrow buttons, and fill blanks from the word bank by keyboard', async ({ page }) => {
  await page.goto('./#/drill/reorder-paragraphs');
  await page.getByRole('button', { name: 'Move paragraph 1 down' }).click();
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByLabel('Result')).toContainText(/Score: \d \/ 3/);

  await page.goto('./#/drill/fib-drag-drop');
  await page.getByRole('button', { name: 'defines' }).click();
  await page.getByRole('button', { name: 'Blank 1, empty' }).click();
  await expect(page.getByRole('button', { name: /Blank 1: defines/ })).toBeVisible();
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByLabel('Result')).toContainText('Score: 1 / 3');
});

test('Summarize Written Text: two sentences score 0; dictionaries load only for writing items', async ({ page }) => {
  const dictionaryRequests: string[] = [];
  page.on('request', (request) => {
    if (/\.(dic|aff)$/.test(request.url())) dictionaryRequests.push(request.url());
  });

  await page.goto('./#/drill/mc-single-reading');
  await expect(page.getByRole('button', { name: 'Check answer' })).toBeVisible();
  expect(dictionaryRequests).toHaveLength(0);

  await page.goto('./#/drill/summarize-written-text');
  const box = page.getByLabel('Your response');
  await expect(box).toHaveAttribute('spellcheck', 'false');
  await box.fill('Framing changes behaviour more than price does. Critics call this manipulative but supporters disagree.');
  await expect(page.getByText('Total word count: 14')).toBeVisible();
  await page.getByRole('button', { name: 'Submit' }).click();

  const result = page.getByLabel('Result');
  await expect(result).toContainText('Score: 0 / 9');
  await expect(result).toContainText('it is not one single sentence');
  await expect(result.getByRole('row', { name: /Grammar/ })).toContainText('estimate (weak)');
  await expect(result.getByRole('row', { name: /Form/ })).toContainText('official rule');
  expect(dictionaryRequests.length).toBeGreaterThan(0);
});

test('a recorded answer plays back after a reload @microphone', async ({ page }) => {
  await page.goto('./#/drill/read-aloud');
  await expect(page.getByText(/Beginning in \d+ seconds/)).toBeVisible();
  await page.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(page.getByText('Current status: Recording')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Finish recording' }).click();
  await expect(page.getByText('Current status: Completed')).toBeVisible();
  await expect(page.getByText('Attempt saved.')).toBeVisible();

  await page.reload();
  await page.goto('./#/history');
  await page.getByRole('button', { name: 'Play ra-001' }).click();
  // "Playing (1.5 s)" only appears once the stored audio has been decoded.
  const status = page.getByText(/Play(ing|ed) \((\d+\.\d) s\)/);
  await expect(status).toBeVisible();
  const seconds = Number((await status.textContent())?.match(/\((\d+\.\d) s\)/)?.[1]);
  expect(seconds).toBeGreaterThan(1);
});

test('Answer Short Question stops recording when no speech starts within 3 seconds @microphone', async ({ page }) => {
  // A very high minimum level means the fake microphone's tone never counts as speech.
  await page.addInitScript(() => {
    localStorage.setItem('pte-superior-trainer.settings', JSON.stringify({ audioLeadInSeconds: 0, silence: { thresholdRatio: 3, minThresholdRms: 0.99, minSpeechMs: 150 } }));
    // Headless browsers have no speech voices; the prompt audio is not under test here, so it ends at once.
    window.speechSynthesis.speak = (utterance) => void setTimeout(() => utterance.dispatchEvent(new Event('end')), 50);
  });
  await page.goto('./#/drill/answer-short-question');
  await expect(page.getByText('no speech was detected within 3 seconds')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Length: 3\.\d s/)).toBeVisible();
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const NOTE = 'iOS: listening items unreliable until audio pack is generated.';

test.describe('on an iPhone', () => {
  test.use({ userAgent: IPHONE });
  test('the iOS audio note shows only on a listening item without an MP3', async ({ page }) => {
    await page.goto('./#/drill/mc-single-listening');
    await expect(page.getByRole('button', { name: 'Check answer' })).toBeVisible();
    await expect(page.getByText(NOTE)).toHaveCount(0);

    // No audio pack: the item falls back to speech synthesis, so the note appears.
    await page.route('**/audio/manifest.json', (route) => route.fulfill({ status: 404 }));
    await page.reload();
    await expect(page.getByText(NOTE)).toBeVisible();
    await page.goto('./#/drill/mc-single-reading');
    await expect(page.getByRole('button', { name: 'Check answer' })).toBeVisible();
    await expect(page.getByText(NOTE)).toHaveCount(0);
  });
});

test('other devices do not see the iOS audio note', async ({ page }) => {
  await page.goto('./#/drill/mc-single-listening');
  await expect(page.getByRole('button', { name: 'Check answer' })).toBeVisible();
  await expect(page.getByText(NOTE)).toHaveCount(0);
});

test('a drill serves unseen items first; an item can be reported, and the report is in the export', async ({ page }) => {
  await page.goto('./#/drill/mc-multiple-reading');
  const counter = page.getByText(/Drill · item \d+ of \d+/);
  // 40 in the bank, 15 reserved for the five mocks.
  await expect(counter).toHaveText('Drill · item 1 of 25');
  await page.getByLabel('Prescribing antibiotics for illnesses caused by viruses').check();
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByText('Attempt saved.')).toBeVisible();

  // Tried now, so it moves behind every unseen item.
  await page.reload();
  await expect(counter).toHaveText('Drill · item 1 of 25');
  await expect(page.getByLabel('Prescribing antibiotics for illnesses caused by viruses')).toHaveCount(0);

  await page.getByRole('button', { name: 'Report this item' }).click();
  const form = page.getByRole('form', { name: /Report mcm-r-\d+/ });
  const reported = (await form.getAttribute('aria-label'))!.replace('Report ', '');
  await form.getByLabel(/What is wrong/).selectOption('More than one right answer');
  await form.getByLabel('Note (optional)').fill('Options B and D both fit the second paragraph.');
  await form.getByRole('button', { name: 'Save report' }).click();
  await expect(page.getByText('Report saved.')).toBeVisible();

  await page.goto('./#/history');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export data (JSON)' }).click();
  const file = await (await download).path();
  const data = JSON.parse(await (await import('node:fs/promises')).readFile(file, 'utf8'));
  expect(data.app).toBe('pte-superior-trainer');
  expect(data.attempts.map((a: { itemId: string }) => a.itemId)).toContain('mcm-r-001');
  expect(data.reports).toEqual([
    expect.objectContaining({ itemId: reported, type: 'mc-multiple-reading', reason: 'More than one right answer', note: 'Options B and D both fit the second paragraph.' }),
  ]);
});

test('a listening item plays its pre-generated MP3, then caches it for offline use', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const mp3 = page.waitForResponse(/\/audio\/write-from-dictation\/wfd-001\.mp3$/, { timeout: 30_000 });
  await page.goto('./#/drill/write-from-dictation');
  expect((await mp3).ok()).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'Audio' })).toContainText('Completed', { timeout: 30_000 });
  const cached = await page.evaluate(async () => (await (await caches.open('item-audio')).keys()).map((r) => r.url));
  expect(cached.some((url) => url.endsWith('/audio/write-from-dictation/wfd-001.mp3'))).toBe(true);
});
