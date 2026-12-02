import { expect, test } from '@playwright/test';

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
