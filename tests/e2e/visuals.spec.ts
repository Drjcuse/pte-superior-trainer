import { expect, test } from '@playwright/test';

/**
 * Every Describe Image visual: no two SVG labels overlap, none spills outside its
 * drawing, and no label sits on another labelled shape (e.g. a map's compass on a region). Runs over the whole bank, so new chart items are checked as they land.
 * Set VISUAL_SHOTS=<dir> to also save a screenshot of each visual for a manual look.
 */
test('Describe Image visuals have no overlapping or clipped labels @microphone', async ({ page }) => {
  test.setTimeout(120_000);
  // Every chart in the bank, including those reserved for mocks.
  await page.addInitScript(() => localStorage.setItem('pte-superior-trainer.test', 'id-order,all-items'));
  await page.goto('./#/drill/describe-image');
  const counter = page.getByText(/Drill · item \d+ of \d+/);
  const total = Number((await counter.textContent())?.match(/of (\d+)/)?.[1]);
  expect(total).toBeGreaterThan(0);

  const problems: string[] = [];
  for (let i = 0; i < total; i++) {
    await expect(counter).toHaveText(`Drill · item ${i + 1} of ${total}`);
    const figure = page.locator('figure').first();
    await expect(figure).toBeVisible();
    const found = await figure.evaluate((element) => {
      // Tables and process diagrams are HTML and wrap on their own; only SVG labels can collide.
      const svg = element.querySelector('svg');
      if (!svg) return [];
      const box = svg.getBoundingClientRect();
      const labels = [...svg.querySelectorAll('text')]
        .filter((t) => (t.textContent ?? '').trim() !== '')
        .map((t) => ({ text: t.textContent ?? '', r: t.getBoundingClientRect(), group: t.closest('g') }));
      // Shapes drawn together with their own label: map regions, bars with their value.
      const shapes = [...svg.querySelectorAll('g')]
        .filter((g) => g.querySelector(':scope > text'))
        .flatMap((g) => [...g.querySelectorAll(':scope > rect')].map((rect) => ({ group: g, r: rect.getBoundingClientRect() })));
      const issues: string[] = [];
      const slack = 1;
      for (const { text, r } of labels) {
        if (r.left < box.left - slack || r.right > box.right + slack || r.top < box.top - slack || r.bottom > box.bottom + slack) {
          issues.push(`"${text}" is clipped`);
        }
      }
      for (let a = 0; a < labels.length; a++) {
        for (let b = a + 1; b < labels.length; b++) {
          const p = labels[a]!.r;
          const q = labels[b]!.r;
          const overlapX = Math.min(p.right, q.right) - Math.max(p.left, q.left);
          const overlapY = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          if (overlapX > slack && overlapY > slack) issues.push(`"${labels[a]!.text}" overlaps "${labels[b]!.text}"`);
        }
      }
      for (const label of labels) {
        for (const shape of shapes) {
          if (shape.group === label.group) continue;
          const overlapX = Math.min(label.r.right, shape.r.right) - Math.max(label.r.left, shape.r.left);
          const overlapY = Math.min(label.r.bottom, shape.r.bottom) - Math.max(label.r.top, shape.r.top);
          if (overlapX > slack && overlapY > slack) issues.push(`"${label.text}" sits on another labelled shape`);
        }
      }
      return issues;
    });
    const heading = (await figure.locator('figcaption').textContent()) ?? '';
    problems.push(...found.map((issue) => `item ${i + 1} (${heading.trim()}): ${issue}`));
    if (process.env.VISUAL_SHOTS) await figure.screenshot({ path: `${process.env.VISUAL_SHOTS}/di-${String(i + 1).padStart(3, '0')}.png` });
    await page.getByRole('button', { name: 'Next' }).click();
  }
  expect(problems).toEqual([]);
});
