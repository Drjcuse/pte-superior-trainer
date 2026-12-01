import nspell from 'nspell';
import type { SpellingVariant } from '../config.ts';

/** A Hunspell dictionary: the contents of its .aff and .dic files. */
export interface DictionarySource {
  aff: string | Uint8Array;
  dic: string | Uint8Array;
}

/**
 * Builds the word check used by the Spelling trait. A word is correct if any
 * enabled variant's dictionary accepts it.
 */
export function createSpellChecker(
  sources: Record<SpellingVariant, DictionarySource>,
  enabled: Record<SpellingVariant, boolean>,
): (word: string) => boolean {
  const checkers = (Object.keys(sources) as SpellingVariant[])
    .filter((variant) => enabled[variant])
    .map((variant) => nspell(sources[variant] as Parameters<typeof nspell>[0]));
  return (word) => checkers.some((checker) => checker.correct(word));
}
