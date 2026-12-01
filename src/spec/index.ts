import raw from './items.json' with { type: 'json' };
import { testSpecSchema, type ItemSpec, type ItemTypeId, type PartId } from './schema.ts';

/** The post-August-2025 test format, validated once at module load. */
export const testSpec = testSpecSchema.parse(raw);

const byId = new Map(testSpec.items.map((item) => [item.id, item]));

export function itemSpec(id: ItemTypeId): ItemSpec {
  const spec = byId.get(id);
  if (!spec) throw new Error(`No spec for item type "${id}"`);
  return spec;
}

export function itemsInPart(part: PartId): ItemSpec[] {
  return testSpec.items.filter((item) => item.part === part);
}

export const scoredItems: ItemSpec[] = testSpec.items.filter((item) => item.scoring.method !== 'unscored');
