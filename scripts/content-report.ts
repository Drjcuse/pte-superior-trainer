// Counts the content bank against the v1 volume targets, with topic, difficulty and
// audio-length spread. Run: pnpm content:report
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spokenText } from '../src/content/markup.ts';
import { CONTENT_TYPE_IDS, estimateSeconds, type ContentItem, type ContentTypeId } from '../src/content/schemas.ts';
import { itemSpec } from '../src/spec/index.ts';

/** Drill-pool minimums from the build prompt. */
const DRILL_MINIMUM: Record<ContentTypeId, number> = {
  'read-aloud': 60, 'repeat-sentence': 150, 'describe-image': 50, 'retell-lecture': 25, 'answer-short-question': 80,
  'summarize-group-discussion': 20, 'respond-to-situation': 30, 'summarize-written-text': 20, 'write-essay': 25,
  'fib-dropdown': 50, 'mc-multiple-reading': 25, 'reorder-paragraphs': 30, 'fib-drag-drop': 45, 'mc-single-reading': 25,
  'summarize-spoken-text': 15, 'mc-multiple-listening': 25, 'fib-listening': 25, 'highlight-correct-summary': 25,
  'mc-single-listening': 25, 'select-missing-word': 20, 'highlight-incorrect-words': 30, 'write-from-dictation': 150,
};
const MOCKS = 5;

const root = join(import.meta.dirname, '..', 'content');
const rows = [];
let total = 0;
let totalTarget = 0;
for (const type of CONTENT_TYPE_IDS) {
  const dir = join(root, type);
  const items: ContentItem[] = statSync(dir, { throwIfNoEntry: false })?.isDirectory()
    ? readdirSync(dir).filter((n) => n.endsWith('.json')).flatMap((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')) as ContentItem[])
    : [];
  const spec = itemSpec(type);
  const mock = MOCKS * spec.countPerMock.max;
  const target = DRILL_MINIMUM[type] + mock;
  const byDifficulty = (d: string) => items.filter((i) => i.difficulty === d).length;
  const topics = new Set(items.map((i) => i.topic)).size;
  const range = spec.input.audioSeconds;
  let outside = '';
  if (range) {
    const seconds = items.flatMap((i) => {
      if ('audio' in i && 'text' in i.audio) return [estimateSeconds(i.audio.text, 1)];
      if ('audio' in i && 'turns' in i.audio) return [estimateSeconds(i.audio.turns.map((t) => spokenText(t.text)).join(' '), 1)];
      return [];
    });
    outside = String(seconds.filter((s) => s < range.min || s > range.max).length);
  }
  const c1c2 = items.length ? Math.round((100 * (byDifficulty('C1') + byDifficulty('C2'))) / items.length) : 0;
  rows.push({
    type,
    items: items.length,
    'drill min': DRILL_MINIMUM[type],
    'drill + 5 mocks': target,
    'to go': Math.max(0, target - items.length),
    'B2/C1/C2': `${byDifficulty('B2')}/${byDifficulty('C1')}/${byDifficulty('C2')}`,
    'C1+C2 %': c1c2,
    topics: `${topics}/9`,
    'outside audio range @150wpm': outside,
  });
  total += items.length;
  totalTarget += target;
}
console.table(rows);
console.log(`Total ${total} of ${totalTarget} (drill minimum + ${MOCKS} non-overlapping mocks at the top of each count range).`);
