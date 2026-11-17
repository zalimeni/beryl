import { describe, expect, it } from 'vitest';
import {
  buildCatalogIndex,
  compoundParts,
  matchCanonical,
  matchLineItem,
  matchWithIndex,
  type CatalogEntry,
} from './match';
import { parseIngredientLine } from './parse';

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

describe('compoundParts', () => {
  it.each([
    ['cumin and paprika', ['cumin', 'paprika']],
    ['Cumin  &  Paprika', ['cumin', 'paprika']],
    ['salt and/or pepper', ['salt', 'pepper']],
    ['butter or oil', ['butter', 'oil']],
    ['salt and pepper and garlic', ['salt', 'pepper', 'garlic']],
    ['egg', null],
    ['brandy', null],
    ['and', null],
    ['half and half', null],
    ['mac and cheese sauce', null],
  ])('splits %j into %j', (item, parts) => {
    expect(compoundParts(item)).toEqual(parts);
  });
});

describe('matchLineItem', () => {
  const index = buildCatalogIndex([
    ...catalog,
    { id: 'cumin-id', name: 'cumin', aliases: ['ground cumin'] },
    { id: 'paprika-id', name: 'paprika', aliases: [] },
    { id: 'sp-id', name: 'salt and pepper', aliases: ['salt & pepper'] },
    { id: 'salt-id', name: 'salt', aliases: [] },
    { id: 'hh-id', name: 'half-and-half', aliases: [] },
  ]);

  it.each([
    ['tomatoes', 'tomato-id', 'singular'],
    ['salt and pepper', 'sp-id', 'name'],
    ['cumin and paprika', 'cumin-id', 'compound'],
    ['paprika and cumin', 'paprika-id', 'compound'],
    ['ground cumin & paprika', 'cumin-id', 'compound'],
    ['cumin and/or paprika', 'cumin-id', 'compound'],
    ['tomatoes or eggs', 'tomato-id', 'compound'],
    ['cumin, paprika', null, 'none'],
    ['cumin and spice', null, 'none'],
    ['seasoning and salt', null, 'none'],
    ['fruit or eggs', null, 'none'],
    ['half and half', null, 'none'],
    ['coriander leaves and cumin', null, 'none'],
    ['onion and garlic', null, 'none'],
  ])('matches %j to %s by %s', (item, id, method) => {
    expect(matchLineItem(item, index)).toEqual({ id, method });
  });

  // A compound match must never clear a line on its own.
  it.each([
    'cumin and paprika',
    '1 tsp cumin & paprika',
    'cumin and/or paprika',
    '1 tsp each cumin and paprika',
    'cumin and paprika, to taste',
  ])('%j keeps a parser flag for two ingredients', (line) => {
    const parsed = parseIngredientLine(line);
    expect(matchLineItem(parsed.item ?? '', index).method).toBe('compound');
    expect(parsed.reviewReasons).toEqual(
      expect.arrayContaining([expect.stringMatching(/^(?:multi-item|alternative)$/)]),
    );
  });
});
