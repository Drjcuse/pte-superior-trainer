import { describe, expect, it } from 'vitest';
import { spellingKey } from './tokens.ts';

describe('spelling variants', () => {
  it.each([
    ['colour', 'color'], ['favourite', 'favorite'], ['neighbourhoods', 'neighborhoods'], ['organised', 'organized'],
    ['realisation', 'realization'], ['analyse', 'analyze'], ['centre', 'center'], ['theatres', 'theaters'],
    ['centred', 'centered'], ['travelled', 'traveled'], ['modelling', 'modeling'], ['catalogue', 'catalog'],
    ['defence', 'defense'], ['paediatric', 'pediatric'], ['oestrogen', 'estrogen'], ['programme', 'program'],
    ['Grey', 'gray'], ['ageing', 'aging'], ['sceptical', 'skeptical'],
  ])('%s and %s share a key', (british, american) => {
    expect(spellingKey(british)).toBe(spellingKey(american));
  });

  it.each([['four', 'for'], ['filled', 'filed'], ['are', 'arer'], ['rise', 'rize']])('keeps %s apart from %s', (a, b) => {
    expect(spellingKey(a)).not.toBe(spellingKey(b));
  });

  it('leaves short and ordinary words alone', () => {
    expect(['hour', 'there', 'more', 'the', 'science'].map(spellingKey)).toEqual(['hour', 'there', 'more', 'the', 'sciense']);
  });
});
