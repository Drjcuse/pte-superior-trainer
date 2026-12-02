// Writes content/mocks.json: the items reserved for the five mock exams. Run once, when
// the bank is complete: pnpm content:reserve-mocks. It refuses to overwrite an existing
// plan (items she has drilled must never move into a mock) unless given --force.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkMockPlan, reserveMocks } from '../src/content/pools.ts';
import type { ContentItem } from '../src/content/schemas.ts';

const root = join(import.meta.dirname, '..', 'content');
const out = join(root, 'mocks.json');
if (existsSync(out) && !process.argv.includes('--force')) {
  console.error('content/mocks.json already exists; pass --force to rebuild it.');
  process.exit(1);
}
const items: ContentItem[] = [];
const keep = new Set<string>();
for (const type of readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory())) {
  for (const name of readdirSync(join(root, type)).filter((n) => n.endsWith('.json'))) {
    const batch = JSON.parse(readFileSync(join(root, type, name), 'utf8')) as ContentItem[];
    items.push(...batch);
    if (name === 'seed.json') for (const item of batch) keep.add(item.id);
  }
}
const plan = reserveMocks(items, keep);
const errors = checkMockPlan(plan, items);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
writeFileSync(out, `${JSON.stringify(plan, null, 2)}\n`);
console.log(`Reserved ${[...plan.mocks].reduce((n, m) => n + Object.values(m.items).flat().length, 0)} items for ${plan.mocks.length} mocks.`);
