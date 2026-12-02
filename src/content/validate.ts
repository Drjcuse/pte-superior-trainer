import { z } from 'zod';
import { findDuplicates } from './duplicates.ts';
import { checkMockPlan, type MockPlan } from './pools.ts';
import { CONTENT_TYPE_IDS, contentSchemas, isContentTypeId, type ContentItem, type ContentTypeId } from './schemas.ts';

/** One parsed file from content/<itemType>/<name>.json. */
export interface ContentFile {
  /** The directory name, which must be an item type id. */
  directory: string;
  /** Path used in error messages. */
  path: string;
  data: unknown;
}

export interface ValidationResult {
  errors: string[];
  counts: Record<ContentTypeId, number>;
  items: ContentItem[];
}

/**
 * Validates every content file against its item type's schema, checks ids are unique,
 * rejects near-duplicates across the whole bank (see duplicates.ts for the rules) and,
 * given the mock plan, checks it (see pools.ts).
 */
export function validateContent(files: ContentFile[], mockPlan?: MockPlan): ValidationResult {
  const errors: string[] = [];
  const counts = Object.fromEntries(CONTENT_TYPE_IDS.map((id) => [id, 0])) as Record<ContentTypeId, number>;
  const firstSeenIn = new Map<string, string>();
  const valid: ContentItem[] = [];

  for (const file of files) {
    const type = file.directory;
    if (!isContentTypeId(type)) {
      errors.push(`${file.path}: "${type}" is not an item type`);
      continue;
    }
    if (!Array.isArray(file.data)) {
      errors.push(`${file.path}: must contain a JSON array of items`);
      continue;
    }
    file.data.forEach((entry: unknown, index) => {
      const result = contentSchemas[type].safeParse(entry);
      if (!result.success) {
        errors.push(`${file.path}[${index}]: ${z.prettifyError(result.error).replace(/\n/g, '\n    ')}`);
        return;
      }
      const { id } = result.data;
      const earlier = firstSeenIn.get(id);
      if (earlier) errors.push(`${file.path}[${index}]: id "${id}" is already used in ${earlier}`);
      else {
        firstSeenIn.set(id, file.path);
        valid.push(result.data as ContentItem);
      }
      counts[type] += 1;
    });
  }
  for (const pair of findDuplicates(valid)) {
    errors.push(`near-duplicate: ${pair.a} and ${pair.b} ${pair.reason}`);
  }
  if (mockPlan) errors.push(...checkMockPlan(mockPlan, valid));
  return { errors, counts, items: valid };
}
