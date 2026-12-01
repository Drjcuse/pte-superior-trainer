import type { AppConfig } from '../config.ts';
import { contentStems, LOOSE, sentences, tokens } from './tokens.ts';

/**
 * Filler that would fit any prompt. Pearson scores memorised material as irrelevant,
 * and enough of it sets Content to 0.
 */
export const GENERIC_PHRASES = [
  'the given image',
  'provides a clear picture',
  'it can be clearly seen',
  'gives us a lot of information',
  'is very informative',
  'plays a vital role',
  'in this modern world',
  'a hotly debated topic',
  'has both advantages and disadvantages',
  'there are many factors',
  'the speaker was discussing',
  'the speaker talked about many things',
];

export interface TemplateRisk {
  /** True means: warn "Template risk - this may score Content 0". */
  risk: boolean;
  /** Share of sentences that carry nothing specific to the prompt. */
  genericShare: number;
  genericSentences: string[];
  matchedPhrases: string[];
}

/**
 * A sentence is generic when it holds a known filler phrase or no word taken from
 * the prompt material (passage, script, image labels, situation). The response is
 * flagged when more than the configured share of its sentences is generic.
 */
export function templateRisk(
  response: string,
  promptMaterial: readonly string[],
  config: Pick<AppConfig, 'heuristics'>,
): TemplateRisk {
  const promptWords = new Set(promptMaterial.flatMap(contentStems));
  const matchedPhrases = new Set<string>();
  const all = sentences(response);
  const genericSentences = all.filter((sentence) => {
    const spoken = ` ${tokens(sentence, LOOSE).join(' ')} `;
    const phrases = GENERIC_PHRASES.filter((phrase) => spoken.includes(` ${phrase} `));
    phrases.forEach((phrase) => matchedPhrases.add(phrase));
    return phrases.length > 0 || !contentStems(sentence).some((word) => promptWords.has(word));
  });
  const genericShare = all.length === 0 ? 0 : genericSentences.length / all.length;
  return {
    risk: genericShare > config.heuristics.templateRiskShare,
    genericShare,
    genericSentences,
    matchedPhrases: [...matchedPhrases],
  };
}
