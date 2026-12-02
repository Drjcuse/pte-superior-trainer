import { expect, test } from '@playwright/test';

test('the strategy coach has a screen per item type, reachable from Practice and from a drill', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: 'Strategy for Summarize Written Text' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Summarize Written Text', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What scores zero' })).toBeVisible();
  await expect(page.getByText('Form 0: not one sentence, under 5 or over 75 words, or all capitals')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Top 3 mistakes' }).locator('xpath=following-sibling::ol[1]').getByRole('listitem')).toHaveCount(3);

  await page.goto('./#/coach');
  for (const name of ['Personal Introduction', 'Respond to a Situation', 'Write from Dictation']) await expect(page.getByRole('link', { name })).toBeVisible();
  await page.getByRole('link', { name: 'Describe Image' }).click();
  await expect(page.getByText(/sets Content to 0 and zeroes the whole item/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mic technique' })).toBeVisible();

  await page.goto('./#/drill/mc-single-reading');
  await page.getByRole('link', { name: 'Strategy' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Multiple Choice, Single Answer (Reading)', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Drill Multiple Choice, Single Answer (Reading)' })).toBeVisible();
});
