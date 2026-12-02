import { describe, expect, it } from 'vitest';
import { findDuplicates, primaryText } from './duplicates.ts';
import type { ContentItem } from './schemas.ts';
import { validateContent } from './validate.ts';

const meta = { difficulty: 'C1', topic: 'science' } as const;
const wfd = (id: string, text: string): ContentItem<'write-from-dictation'> => ({ id, type: 'write-from-dictation', ...meta, audio: { voice: 'uk-female', speed: 1, text } });
const ra = (id: string, text: string): ContentItem<'read-aloud'> => ({ id, type: 'read-aloud', ...meta, text });

describe('near-duplicate check', () => {
  it('passes unrelated items', () => {
    expect(findDuplicates([wfd('wfd-001', 'Coral reefs recover slowly after a marine heatwave.'), wfd('wfd-002', 'The committee postponed its decision on library funding.')])).toEqual([]);
  });

  it('flags two items with more than 60% of their content words in common', () => {
    const pairs = findDuplicates([
      wfd('wfd-001', 'Coral reefs recover slowly after a severe marine heatwave.'),
      wfd('wfd-002', 'Coral reefs recover very slowly after every marine heatwave.'),
    ]);
    expect(pairs).toEqual([{ a: 'wfd-001', b: 'wfd-002', reason: '78% of content words in common' }]);
  });

  it('flags a sentence shared between items of different types', () => {
    const shared = 'Coral reefs recover slowly after a severe marine heatwave.';
    const pairs = findDuplicates([wfd('wfd-001', shared), ra('ra-001', `Oceans are warming quickly. ${shared} Scientists are now testing heat-tolerant corals in nurseries along the coast.`)]);
    expect(pairs[0]?.reason).toBe('share the sentence "coral reefs recover slowly after a severe marine heatwave"');
  });

  it('lets essay prompts share the standard task instruction', () => {
    const essay = (id: string, prompt: string) => ({ id, type: 'write-essay', ...meta, prompt, contentPoints: [], modelAnswer: 'x' }) as unknown as ContentItem;
    const instruction = 'Discuss both views and give your own opinion.';
    expect(findDuplicates([essay('we-001', `Cities should ban private cars from their centres. ${instruction}`), essay('we-002', `Universities should abolish written examinations. ${instruction}`)])).toEqual([]);
  });

  it('flags a short item whose content words all sit inside a longer one', () => {
    const pairs = findDuplicates([
      wfd('wfd-001', 'Coral reefs recover slowly after marine heatwaves.'),
      ra('ra-001', 'After repeated marine heatwaves, coral reefs often recover slowly, and some never return to their earlier condition at all.'),
    ]);
    expect(pairs[0]?.reason).toBe("100% of the shorter one's content words appear in the other");
  });

  it('treats two items with no content words as identical', () => {
    expect(findDuplicates([wfd('wfd-001', 'It is what it is.'), wfd('wfd-002', 'So it is.')])[0]?.reason).toBe('100% of content words in common');
  });

  it('reads the defining text of every item shape', () => {
    const point = { point: 'p', keywords: ['p'] };
    const opts = [{ text: 'a', correct: true }];
    const items = [
      { type: 'fib-dropdown', text: 'A {{gap}} here.' },
      { type: 'summarize-written-text', passage: 'Passage.' },
      { type: 'write-essay', prompt: 'Prompt.' },
      { type: 'reorder-paragraphs', paragraphs: ['One.', 'Two.'] },
      { type: 'describe-image', modelAnswer: 'Answer.' },
      { type: 'summarize-group-discussion', audio: { turns: [{ text: 'Hi.' }, { text: 'Bye.' }] } },
      { type: 'highlight-incorrect-words', audio: { text: 'The {{cat|dog}} sat.' }, options: opts, rubric: point },
    ] as unknown as ContentItem[];
    expect(items.map(primaryText)).toEqual(['A gap here.', 'Passage.', 'Prompt.', 'One. Two.', 'Answer.', 'Hi. Bye.', 'The cat sat.']);
  });

  it('is part of content validation', () => {
    const files = [{ directory: 'write-from-dictation', path: 'x.json', data: [wfd('wfd-001', 'Coral reefs recover slowly after marine heatwaves.'), wfd('wfd-002', 'Coral reefs recover slowly after marine heatwaves.')] }];
    expect(validateContent(files).errors).toEqual(['near-duplicate: wfd-001 and wfd-002 share the sentence "coral reefs recover slowly after marine heatwaves"']);
  });
});
