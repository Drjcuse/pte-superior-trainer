// Validates content/<itemType>/*.json against the Zod schemas. Runs before every build.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { MockPlan } from '../src/content/pools.ts';
import { validateContent, type ContentFile } from '../src/content/validate.ts';

const root = join(import.meta.dirname, '..', 'content');
const files: ContentFile[] = [];
const unreadable: string[] = [];

if (existsSync(root)) {
  for (const directory of readdirSync(root)) {
    const dir = join(root, directory);
    if (!statSync(dir).isDirectory()) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      const path = join('content', directory, name);
      try {
        files.push({ directory, path, data: JSON.parse(readFileSync(join(dir, name), 'utf8')) });
      } catch (error) {
        unreadable.push(`${path}: ${(error as Error).message}`);
      }
    }
  }
}

const planPath = join(root, 'mocks.json');
if (!existsSync(planPath)) unreadable.push('content/mocks.json is missing (pnpm content:reserve-mocks)');
const plan = existsSync(planPath) ? (JSON.parse(readFileSync(planPath, 'utf8')) as MockPlan) : undefined;
const { errors, counts } = validateContent(files, plan);
const all = [...unreadable, ...errors];

console.table(counts);
if (all.length > 0) {
  console.error(`\n${all.length} content error(s):\n` + all.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`Content OK: ${Object.values(counts).reduce((a, b) => a + b, 0)} items in ${files.length} file(s).`);
