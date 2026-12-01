// Hunspell dictionaries are about 550 KB each, so they are fetched only when a writing
// item opens, and only for the enabled variants. The service worker caches them at
// runtime; they are not part of the precached app shell.
import auAff from '../../node_modules/dictionary-en-au/index.aff?url';
import auDic from '../../node_modules/dictionary-en-au/index.dic?url';
import gbAff from '../../node_modules/dictionary-en-gb/index.aff?url';
import gbDic from '../../node_modules/dictionary-en-gb/index.dic?url';
import usAff from '../../node_modules/dictionary-en/index.aff?url';
import usDic from '../../node_modules/dictionary-en/index.dic?url';
import type { AppConfig, SpellingVariant } from '../config.ts';
import type { DictionarySource } from '../scoring/dictionary.ts';

const FILES: Record<SpellingVariant, { aff: string; dic: string }> = {
  'en-AU': { aff: auAff, dic: auDic },
  'en-GB': { aff: gbAff, dic: gbDic },
  'en-US': { aff: usAff, dic: usDic },
};

const loaded = new Map<SpellingVariant, Promise<DictionarySource>>();

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load dictionary file ${url}`);
  return response.text();
}

function loadVariant(variant: SpellingVariant): Promise<DictionarySource> {
  let pending = loaded.get(variant);
  if (!pending) {
    const { aff, dic } = FILES[variant];
    pending = Promise.all([fetchText(aff), fetchText(dic)]).then(([affText, dicText]) => ({ aff: affText, dic: dicText }));
    pending.catch(() => loaded.delete(variant));
    loaded.set(variant, pending);
  }
  return pending;
}

/** Loads the dictionaries for the enabled variants and returns the word check. */
export async function loadSpellChecker(enabled: AppConfig['spellingVariants']): Promise<(word: string) => boolean> {
  const variants = (Object.keys(FILES) as SpellingVariant[]).filter((variant) => enabled[variant]);
  const [{ default: nspell }, sources] = await Promise.all([import('nspell'), Promise.all(variants.map(loadVariant))]);
  const checkers = sources.map((source) => nspell(source as Parameters<typeof nspell>[0]));
  return (word) => checkers.some((checker) => checker.correct(word));
}
