import mocks from '../../content/mocks.json';
import { drillPool, type MockPlan } from './pools.ts';
import type { ContentItem, ContentTypeId } from './schemas.ts';

// Every content file is validated against its schema before the build
// (scripts/validate-content.ts), so the app loads the JSON as already-typed data.
const files = import.meta.glob<ContentItem[]>('/content/*/*.json', { import: 'default' });

function typeOf(path: string): string {
  return path.split('/').at(-2) ?? '';
}

/** Item types that have at least one content file. */
export const typesWithContent = new Set(Object.keys(files).map(typeOf));

/** Every item of one type, in id order (ids are zero-padded, so the order is stable as batches are added). */
export async function loadItems<T extends ContentTypeId>(type: T): Promise<ContentItem<T>[]> {
  const loaders = Object.entries(files).filter(([path]) => typeOf(path) === type);
  const batches = await Promise.all(loaders.map(([, load]) => load()));
  return (batches.flat() as ContentItem<T>[]).toSorted((a, b) => a.id.localeCompare(b.id));
}

/** The items a drill (or targeted drill) may use: the type's items minus those reserved for mocks. */
export async function loadDrillItems<T extends ContentTypeId>(type: T): Promise<ContentItem<T>[]> {
  return drillPool(await loadItems(type), mocks as MockPlan);
}

/** One item by id, or undefined if the bank no longer has it. */
export async function loadItem<T extends ContentTypeId>(type: T, id: string): Promise<ContentItem<T> | undefined> {
  return (await loadItems(type)).find((item) => item.id === id);
}
