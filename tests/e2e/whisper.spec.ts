import { expect, test, type Page } from '@playwright/test';

// The microphone is tests/fixtures/speech.wav: an 11-second public-domain speech
// ("... ask not what your country can do for you ...").

async function recordAndTranscribe(page: Page) {
  await page.goto('./#/drill/read-aloud');
  await page.getByRole('button', { name: 'Skip the wait' }).click();
  await expect(page.getByText('Current status: Recording')).toBeVisible();
  await page.waitForTimeout(11_500);
  await page.getByRole('button', { name: 'Finish recording' }).click();
  await expect(page.getByText(/ask not what your country can do for you/i)).toBeVisible({ timeout: 240_000 });
}

test('a spoken answer is transcribed, scored with labelled estimates, and works offline afterwards @whisper', async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('pte-superior-trainer.settings', JSON.stringify({ asrModel: 'tiny.en' })));
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await recordAndTranscribe(page);
  const result = page.getByLabel('Result');
  await expect(result.getByRole('row', { name: /Content/ })).toContainText('estimate');
  await expect(result.getByRole('row', { name: /Pronunciation/ })).toContainText('estimate (weak)');
  await expect(result.getByRole('row', { name: /Oral Fluency/ })).toContainText(/[0-5] \/ 5/);
  await expect(page.getByText(/Pace: \d+ words per minute/)).toBeVisible();

  // Settings reports which backend and model the recogniser loaded, and how long it took.
  await page.goto('./#/settings');
  await expect(page.getByTestId('asr-diagnostics')).toHaveText(/Diagnostics: (WebGPU|WASM) · onnx-community\/whisper-tiny\.en\S* · loaded in \d+\.\d s/);

  // The score reaches the saved attempt.
  await page.goto('./#/history');
  await expect(page.getByRole('row', { name: /ra-001/ }).first()).toContainText(/\d+ \/ \d+/);

  // Model and runtime are now cached: the same flow works with the network off.
  await context.setOffline(true);
  await page.reload();
  await recordAndTranscribe(page);
});

test('Describe Image shows the chart and a correctable content checklist @whisper', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pte-superior-trainer.settings', JSON.stringify({ asrModel: 'tiny.en' })));
  await page.goto('./#/drill/describe-image');
  await expect(page.getByRole('img', { name: /Bar chart: Average annual rainfall/ })).toBeVisible();
  await page.getByRole('button', { name: 'Skip the wait' }).click();
  await page.waitForTimeout(6000);
  await page.getByRole('button', { name: 'Finish recording' }).click();

  const result = page.getByLabel('Result');
  await expect(result).toBeVisible({ timeout: 240_000 });
  await expect(result).toContainText('Score: 0 / 11');
  await expect(result).toContainText('Pronunciation is n/a');

  // Ticking checks by hand lifts Content off 0, so the item is no longer zeroed.
  await page.getByLabel('Names the type of image').check();
  await page.getByLabel(/Main trend/).check();
  await expect(result).not.toContainText('Score: 0 / 11');
});
