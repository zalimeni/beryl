import { describe, expect, it } from 'vitest';
import { buildCatalogIndex, matchCanonical, matchWithIndex, type CatalogEntry } from './match';

const catalog: CatalogEntry[] = [
  { id: 'tomato-id', name: 'tomato', aliases: ['roma tomato'] },
  { id: 'scallion-id', name: 'green onion', aliases: ['scallion', 'spring onion'] },
  { id: 'egg-id', name: 'egg', aliases: [] },
  { id: 'chickpea-id', name: 'chickpea', aliases: ['garbanzo beans'] },
  { id: 'cilantro-id', name: 'cilantro', aliases: ['coriander leaves'] },
  { id: 'coriander-id', name: 'coriander', aliases: ['coriander leaves'] },
];

describe('matchCanonical', () => {
  it.each([
    ['tomato', 'tomato-id', 'name'],
    ['Tomato', 'tomato-id', 'name'],
    ['  green   onion ', 'scallion-id', 'name'],
    ['scallion', 'scallion-id', 'alias'],
    ['spring onion', 'scallion-id', 'alias'],
    ['tomatoes', 'tomato-id', 'singular'],
    ['green onions', 'scallion-id', 'singular'],
    ['scallions', 'scallion-id', 'singular'],
    ['garbanzo bean', 'chickpea-id', 'singular'],
    ['eggs', 'egg-id', 'singular'],
  ])('matches %j to %s by %s', (item, id, method) => {
    expect(matchCanonical(item, catalog)).toEqual({ id, method });
  });

  it.each(['', '   ', 'cherry tomato', 'onion', 'tomato paste', 'egg yolk', 'tomatillo'])(
    'does not match %j',
    (item) => {
      expect(matchCanonical(item, catalog)).toEqual({ id: null, method: 'none' });
    },
  );

  it('prefers a name over an alias', () => {
    const entries: CatalogEntry[] = [
      { id: 'a', name: 'cream', aliases: [] },
      { id: 'b', name: 'heavy cream', aliases: ['cream'] },
    ];
    expect(matchCanonical('cream', entries)).toEqual({ id: 'a', method: 'name' });
  });

  it('refuses to pick between two ingredients that share an alias', () => {
    expect(matchCanonical('coriander leaves', catalog)).toEqual({ id: null, method: 'none' });
  });

  it('refuses when the singular form is ambiguous', () => {
    const entries: CatalogEntry[] = [
      { id: 'a', name: 'tomato', aliases: [] },
      { id: 'b', name: 'tomatos', aliases: [] },
    ];
    expect(matchCanonical('tomatoes', entries)).toEqual({ id: null, method: 'none' });
    expect(matchCanonical('tomato', entries)).toEqual({ id: 'a', method: 'name' });
  });

  it('accepts a name that appears twice for the same ingredient', () => {
    const entries: CatalogEntry[] = [{ id: 'a', name: 'egg', aliases: ['egg', 'eggs'] }];
    expect(matchCanonical('eggs', entries)).toEqual({ id: 'a', method: 'alias' });
  });

  it('matches against an empty catalog', () => {
    expect(matchCanonical('egg', [])).toEqual({ id: null, method: 'none' });
  });
});

describe('buildCatalogIndex', () => {
  it('gives the same answers as matchCanonical for many lines', () => {
    const index = buildCatalogIndex(catalog);
    for (const item of ['tomatoes', 'scallion', 'egg', 'flour']) {
      expect(matchWithIndex(item, index)).toEqual(matchCanonical(item, catalog));
    }
  });
});
