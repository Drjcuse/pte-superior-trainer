import us from 'dictionary-en';
import au from 'dictionary-en-au';
import gb from 'dictionary-en-gb';
import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import { createSpellChecker } from './dictionary.ts';
import {
  estimateContent,
  estimateDevelopment,
  estimateGrammar,
  estimateLinguisticRange,
  estimateVocabulary,
  findSpellingErrors,
  scoreForm,
  scoreSpelling,
  totalTraits,
} from './writing.ts';

/** n words of plain prose in sentences of `per` words. */
function prose(n: number, per = 10): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const first = i % per === 0;
    const last = i % per === per - 1 || i === n - 1;
    out.push(`${first ? 'Word' : 'word'}${last ? '.' : ''}`);
  }
  return out.join(' ');
}
/** One sentence of exactly n words. */
const oneSentence = (n: number) => prose(n, n);
const form = (type: Parameters<typeof scoreForm>[0], text: string) => scoreForm(type, text, defaultConfig);

describe('Summarize Written Text form', () => {
  it('1 for a single sentence of 5 to 75 words', () => {
    expect(form('summarize-written-text', oneSentence(5))).toMatchObject({ score: 1, max: 1, wordCount: 5, failures: [] });
    expect(form('summarize-written-text', oneSentence(75)).score).toBe(1);
  });

  it('0 for 76 words', () => {
    expect(form('summarize-written-text', oneSentence(76))).toMatchObject({ score: 0, failures: ['word-count'] });
  });

  it('0 for fewer than 5 words', () => {
    expect(form('summarize-written-text', oneSentence(4)).score).toBe(0);
  });

  it('0 for two sentences', () => {
    const two = 'Glaciers are retreating quickly. This raises the sea level everywhere.';
    expect(form('summarize-written-text', two)).toMatchObject({ score: 0, failures: ['not-one-sentence'] });
  });

  it('0 for all capitals', () => {
    expect(form('summarize-written-text', oneSentence(20).toUpperCase())).toMatchObject({ score: 0, failures: ['all-caps'] });
  });

  it('does not treat a decimal point as a sentence break', () => {
    expect(form('summarize-written-text', 'Sea level rose by 3.5 mm a year, which worries planners.').score).toBe(1);
  });
});

describe('Write Essay form', () => {
  it('2 for 200 to 300 words', () => {
    expect(form('write-essay', prose(200))).toMatchObject({ score: 2, max: 2 });
    expect(form('write-essay', prose(300)).score).toBe(2);
  });

  it('1 for 120 to 199 or 301 to 380 words', () => {
    expect(form('write-essay', prose(120)).score).toBe(1);
    expect(form('write-essay', prose(199)).score).toBe(1);
    expect(form('write-essay', prose(301)).score).toBe(1);
    expect(form('write-essay', prose(380)).score).toBe(1);
  });

  it('0 for 381 words or for 119', () => {
    expect(form('write-essay', prose(381))).toMatchObject({ score: 0, failures: ['word-count'] });
    expect(form('write-essay', prose(119)).score).toBe(0);
  });

  it('0 for an empty response', () => {
    expect(form('write-essay', '')).toMatchObject({ score: 0, wordCount: 0 });
  });

  it('0 for all capitals', () => {
    expect(form('write-essay', prose(250).toUpperCase()).failures).toEqual(['all-caps']);
  });

  it('0 with no punctuation', () => {
    const bare = prose(250).replace(/\./g, '');
    expect(form('write-essay', bare)).toMatchObject({ score: 0, failures: ['no-punctuation'] });
  });

  it('0 for bullet points', () => {
    const bullets = Array.from({ length: 25 }, () => `- ${prose(10)}`).join('\n');
    expect(form('write-essay', bullets)).toMatchObject({ score: 0, failures: ['bullets'] });
  });

  it('0 for very short sentences, with the length a setting', () => {
    const choppy = prose(250, 3);
    expect(form('write-essay', choppy)).toMatchObject({ score: 0, failures: ['very-short-sentences'] });
    const lenient = { heuristics: { ...defaultConfig.heuristics, veryShortSentenceWords: 3 } };
    expect(scoreForm('write-essay', choppy, lenient).score).toBe(2);
  });
});

describe('Summarize Spoken Text form', () => {
  it('2 for 50 to 70 words', () => {
    expect(form('summarize-spoken-text', prose(50)).score).toBe(2);
    expect(form('summarize-spoken-text', prose(70)).score).toBe(2);
  });

  it('1 for 40 to 49 or 71 to 100 words', () => {
    expect(form('summarize-spoken-text', prose(40)).score).toBe(1);
    expect(form('summarize-spoken-text', prose(49)).score).toBe(1);
    expect(form('summarize-spoken-text', prose(71)).score).toBe(1);
    expect(form('summarize-spoken-text', prose(100)).score).toBe(1);
  });

  it('0 for 39 words or for 101', () => {
    expect(form('summarize-spoken-text', prose(39))).toMatchObject({ score: 0, failures: ['word-count'] });
    expect(form('summarize-spoken-text', prose(101)).score).toBe(0);
  });

  it('0 for all capitals, no punctuation or bullets, but not for short sentences', () => {
    expect(form('summarize-spoken-text', prose(60).toUpperCase()).failures).toEqual(['all-caps']);
    expect(form('summarize-spoken-text', prose(60).replace(/\./g, '')).failures).toEqual(['no-punctuation']);
    const bullets = Array.from({ length: 6 }, (_, i) => `${i + 1}. ${prose(10)}`).join('\n');
    expect(form('summarize-spoken-text', bullets).failures).toEqual(['bullets']);
    expect(form('summarize-spoken-text', prose(60, 3)).score).toBe(2);
  });

  it('rejects an item type that has no form rule', () => {
    expect(() => scoreForm('read-aloud' as 'write-essay', 'x', defaultConfig)).toThrow('no form rule');
  });
});

describe('spelling', () => {
  const sources = { 'en-AU': au, 'en-GB': gb, 'en-US': us };
  const all = createSpellChecker(sources, defaultConfig.spellingVariants);
  const usOnly = createSpellChecker(sources, { 'en-AU': false, 'en-GB': false, 'en-US': true });
  const gbOnly = createSpellChecker(sources, { 'en-AU': false, 'en-GB': true, 'en-US': false });

  it('scores 2 for no errors, 1 for one, 0 for more than one', () => {
    expect(scoreSpelling(0)).toEqual({ score: 2, max: 2 });
    expect(scoreSpelling(1).score).toBe(1);
    expect(scoreSpelling(2).score).toBe(0);
    expect(scoreSpelling(5).score).toBe(0);
  });

  it('accepts Australian, British and American spellings by default', () => {
    expect(findSpellingErrors('The colour and the color of the organised, organized program.', all)).toEqual([]);
  });

  it('accepts only the enabled variants when the setting is narrowed', () => {
    expect(findSpellingErrors('The colour faded.', usOnly)).toEqual(['colour']);
    expect(findSpellingErrors('The color faded.', usOnly)).toEqual([]);
    expect(findSpellingErrors('The color faded.', gbOnly)).toEqual(['color']);
    expect(findSpellingErrors('The colour faded.', gbOnly)).toEqual([]);
  });

  it('finds each misspelled word once', () => {
    expect(findSpellingErrors('The goverment said the goverment recieved it.', all)).toEqual(['goverment', 'recieved']);
  });

  it('accepts sentence-initial capitals, possessives, contractions and hyphenated words', () => {
    expect(findSpellingErrors("Governments don't fund the city's long-term plans. A 5 km road is 2nd. 1984.", all)).toEqual([]);
  });

  it('accepts an unknown capitalised word only when it appears in the item material', () => {
    const material = ['A survey by Dr Zorblatt covered the Quenby valley.'];
    expect(findSpellingErrors('The report by Zorblatt was clear.', all, material)).toEqual([]);
    expect(findSpellingErrors("Zorblatt's survey covered Quenby.", all, material)).toEqual([]);
  });

  it('flags an unknown capitalised word that is not in the item material', () => {
    expect(findSpellingErrors('The report by Zorblatt was clear.', all)).toEqual(['zorblatt']);
    expect(findSpellingErrors('The report by Zorblat was clear.', all, ['A survey by Dr Zorblatt.'])).toEqual(['zorblat']);
    expect(findSpellingErrors('Zorblatt wrote the report.', all, ['Nothing relevant.'])).toEqual(['zorblatt']);
  });

  it('handles text and material with no words in them', () => {
    expect(findSpellingErrors('1984', all, ['2024'])).toEqual([]);
  });

  it('does not accept a lower-case copy of a name from the item material', () => {
    expect(findSpellingErrors('The zorblatt survey.', all, ['Dr Zorblatt'])).toEqual(['zorblatt']);
  });

  it('flags a hyphenated word with a misspelled part', () => {
    expect(findSpellingErrors('It was a long-tirm plan.', all)).toEqual(['long-tirm']);
  });
});

describe('item totals and gates', () => {
  const s = (score: number, max: number) => ({ score, max });

  it('adds the traits when nothing is zero', () => {
    const total = totalTraits('summarize-written-text', { content: s(3, 4), form: s(1, 1), grammar: s(2, 2), vocabulary: s(1, 2) });
    expect(total).toEqual({ score: 7, max: 9, zeroedBy: null, traitIds: ['content', 'form', 'grammar', 'vocabulary'] });
  });

  it('scores the item 0 when Content is 0', () => {
    const total = totalTraits('write-essay', {
      content: s(0, 6),
      form: s(2, 2),
      'development-structure-coherence': s(5, 6),
      grammar: s(2, 2),
      'general-linguistic-range': s(5, 6),
      'vocabulary-range': s(2, 2),
      spelling: s(2, 2),
    });
    expect(total).toMatchObject({ score: 0, max: 26, zeroedBy: 'content' });
  });

  it('scores a writing item 0 when Form is 0', () => {
    const total = totalTraits('summarize-spoken-text', {
      content: s(4, 4),
      form: s(0, 2),
      grammar: s(2, 2),
      vocabulary: s(2, 2),
      spelling: s(2, 2),
    });
    expect(total).toMatchObject({ score: 0, max: 12, zeroedBy: 'form' });
  });

  it('scores a speaking item 0 when Content is 0, but not when another trait is 0', () => {
    expect(totalTraits('describe-image', { content: s(0, 6), pronunciation: s(5, 5), 'oral-fluency': s(5, 5) }).score).toBe(0);
    expect(totalTraits('describe-image', { content: s(4, 6), pronunciation: s(0, 5), 'oral-fluency': s(3, 5) }).score).toBe(7);
  });

  it('uses the given maximum for Read Aloud content and has no gate on ungated items', () => {
    expect(totalTraits('read-aloud', { content: s(50, 55), pronunciation: s(4, 5), 'oral-fluency': s(4, 5) })).toMatchObject({ score: 58, max: 65 });
    expect(totalTraits('answer-short-question', { vocabulary: s(0, 1) })).toMatchObject({ score: 0, max: 1, zeroedBy: null });
  });

  it('leaves a trait that cannot be estimated out of the score and the maximum', () => {
    const total = totalTraits('describe-image', { content: s(4, 6), 'oral-fluency': s(4, 5) }, ['pronunciation']);
    expect(total).toEqual({ score: 8, max: 11, zeroedBy: null, traitIds: ['content', 'oral-fluency'] });
  });

  it('refuses to total an item with a trait missing', () => {
    expect(() => totalTraits('repeat-sentence', { content: s(3, 3) })).toThrow('Missing "pronunciation"');
  });
});

describe('writing estimates (heuristics)', () => {
  const points = [
    { point: 'Glaciers are retreating', keywords: ['glaciers', 'retreating'] },
    { point: 'Sea level rises', keywords: ['sea level'] },
    { point: 'Cities must adapt', keywords: ['coastal cities', 'adapt'] },
    { point: 'Costs are high', keywords: ['the'] },
  ];

  it('content follows the share of expected points covered', () => {
    const result = estimateContent('The glacier retreated, so the sea level is rising.', points, 4, defaultConfig);
    expect(result).toEqual({ score: 3, max: 4, covered: [true, true, false, true] });
    expect(estimateContent('Nothing relevant here.', points.slice(0, 3), 4, defaultConfig).score).toBe(0);
    expect(estimateContent('Anything.', [], 4, defaultConfig).score).toBe(0);
  });

  it('content coverage threshold is a setting', () => {
    const strict = { heuristics: { ...defaultConfig.heuristics, keywordCoverage: 1 } };
    expect(estimateContent('The glaciers shrank.', points.slice(0, 1), 4, defaultConfig).score).toBe(4);
    expect(estimateContent('The glaciers shrank.', points.slice(0, 1), 4, strict).score).toBe(0);
  });

  it('grammar is 2 with no surface issues', () => {
    expect(estimateGrammar('Glaciers are retreating. "This matters," she said.')).toEqual({ score: 2, max: 2, issues: [] });
    expect(estimateGrammar('')).toMatchObject({ score: 2, issues: [] });
  });

  it('grammar drops to 1 for one or two issues and 0 for more', () => {
    expect(estimateGrammar('glaciers are retreating.')).toMatchObject({ score: 1, issues: ['sentence-without-capital'] });
    expect(estimateGrammar('Glaciers are are retreating').issues).toEqual(['missing-end-punctuation', 'repeated-word']);
    const poor = estimateGrammar('Then i saw a iceberg , and it melted.');
    expect(poor.issues).toEqual(['lowercase-i', 'space-before-punctuation', 'a-before-vowel']);
    expect(poor.score).toBe(0);
  });

  it('grammar deducts for a Summarize Written Text answer with no final full stop', () => {
    const swt = 'Glaciers are retreating quickly, which raises the sea level and threatens coastal cities';
    expect(estimateGrammar(swt)).toMatchObject({ score: 1, issues: ['missing-end-punctuation'] });
    expect(estimateGrammar(`${swt}.`).score).toBe(2);
  });

  it('vocabulary rewards variety and longer words', () => {
    expect(estimateVocabulary('Retreating glaciers threaten coastal settlements worldwide.')).toMatchObject({ score: 2, max: 2 });
    expect(estimateVocabulary('Big ice melts fast and big ice melts fast and big ice melts.')).toMatchObject({ score: 0 });
    expect(estimateVocabulary('')).toMatchObject({ score: 0, variety: 0, longWordShare: 0 });
  });

  const prompt = 'Some people think cities should ban private cars. Do you agree?';
  const strongEssay = [
    'Although many people depend on private cars, cities that restrict them become healthier because the air improves.',
    'Firstly, traffic fumes cause illness. However, good public transport is needed before any ban, since workers must still travel.',
    'Furthermore, a ban frees space. For example, streets which once held parked vehicles can become markets, while pavements widen.',
    'In conclusion, a gradual restriction is sensible.',
  ].join('\n\n');

  it('development rewards four paragraphs, linking words, a conclusion and an opening on the prompt', () => {
    expect(estimateDevelopment(strongEssay, prompt)).toEqual({
      score: 6,
      max: 6,
      parts: { paragraphs: 2, linking: 2, conclusion: 1, addressesPrompt: 1 },
    });
  });

  it('development gives partial and no credit', () => {
    const three = 'Cars are useful. However, they pollute.\nBecause of this, limits help.\nThat is my view.';
    expect(estimateDevelopment(three, prompt).parts).toEqual({ paragraphs: 1, linking: 1, conclusion: 0, addressesPrompt: 1 });
    expect(estimateDevelopment('Dogs are nice.', prompt)).toMatchObject({ score: 0 });
    expect(estimateDevelopment('', prompt).score).toBe(0);
  });

  it('linguistic range rewards complex sentences, varied length and longer words', () => {
    const varied =
      'Traffic harms everyone. Although restrictions inconvenience commuters, municipalities which prioritise pedestrians consistently report healthier residents, quieter neighbourhoods and considerably stronger local businesses. Evidence supports this. Because alternatives require investment, governments should establish reliable public transport before introducing any comprehensive prohibition on private vehicles downtown.';
    expect(estimateLinguisticRange(varied)).toMatchObject({ score: 6, max: 6 });
    const mixed = 'Cars pollute. Many drivers who commute daily from far suburbs cannot easily switch soon. Buses help. Trains help too. Bikes work.';
    expect(estimateLinguisticRange(mixed).parts).toEqual({ complexSentences: 1, sentenceVariety: 1, wordRange: 1 });
    expect(estimateLinguisticRange('Cars are bad. Cars are loud. Cars are big.').score).toBe(0);
    expect(estimateLinguisticRange('').score).toBe(0);
  });
});
