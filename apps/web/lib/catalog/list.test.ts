import { describe, expect, it } from 'vitest';
import {
  buildPage,
  keptReasons,
  PAGE_SIZE,
  parseQuery,
  queryString,
  type CatalogItem,
  type Usage,
} from './list';

const NONE: Usage = {
  recipeLines: 0,
  recipes: 0,
  aliases: 0,
  preferences: 0,
  queueRows: 0,
  purchases: 0,
  unused: true,
};
const item = (name: string, usage: Partial<Usage> = {}, aliases: string[] = []): CatalogItem => ({
  id: name,
  name,
  aliases,
  usage: { ...NONE, ...usage },
});

const ITEMS = [
  item('tomato', { recipes: 3, recipeLines: 4, unused: false }, ['tomatoes']),
  item('chopped'),
  item('cilantro', { aliases: 1, unused: false }, ['coriander']),
  item('basil'),
];
const names = (query: Parameters<typeof buildPage>[1]) =>
  buildPage(ITEMS, query).items.map((i) => i.name);

describe('parseQuery', () => {
  it.each([
    [{}, { q: '', noRecipe: false, page: 1 }],
    [{ q: ' chop ' }, { q: 'chop', noRecipe: false, page: 1 }],
    [
      { unused: '1', page: '3' },
      { q: '', noRecipe: true, page: 3 },
    ],
    [{ unused: 'yes' }, { q: '', noRecipe: false, page: 1 }],
    [{ page: '0' }, { q: '', noRecipe: false, page: 1 }],
    [{ page: '-2' }, { q: '', noRecipe: false, page: 1 }],
    [{ page: '2.5' }, { q: '', noRecipe: false, page: 1 }],
    [{ page: 'abc' }, { q: '', noRecipe: false, page: 1 }],
    [{ q: ['a', 'b'] }, { q: 'a', noRecipe: false, page: 1 }],
  ])('%j', (params, expected) => {
    expect(parseQuery(params)).toEqual(expected);
  });

  it('cuts a long search short', () => {
    expect(parseQuery({ q: 'x'.repeat(500) }).q).toHaveLength(100);
  });
});

describe('queryString', () => {
  it.each([
    [{ q: '', noRecipe: false, page: 1 }, {}, ''],
    [{ q: 'a b', noRecipe: true, page: 2 }, {}, '?q=a+b&unused=1&page=2'],
    [{ q: 'a', noRecipe: false, page: 4 }, { page: 1 }, '?q=a'],
    [{ q: 'a', noRecipe: false, page: 1 }, { noRecipe: true }, '?q=a&unused=1'],
  ])('%j with %j is %j', (query, overrides, expected) => {
    expect(queryString(query, overrides)).toBe(expected);
  });
});

describe('buildPage', () => {
  it.each([
    [{ q: '', noRecipe: false, page: 1 }, ['basil', 'chopped', 'cilantro', 'tomato']],
    [{ q: '', noRecipe: true, page: 1 }, ['basil', 'chopped', 'cilantro']],
    [{ q: 'chop', noRecipe: false, page: 1 }, ['chopped']],
    [{ q: 'coriander', noRecipe: false, page: 1 }, ['cilantro']],
    [{ q: 'tomato', noRecipe: true, page: 1 }, []],
    [{ q: 'nothing like it', noRecipe: false, page: 1 }, []],
  ])('%j shows %j', (query, expected) => {
    expect(names(query)).toEqual(expected);
  });

  it('pages the list and clamps a page past the end', () => {
    const many = Array.from({ length: PAGE_SIZE * 2 + 1 }, (_, i) =>
      item(`item ${String(i).padStart(3, '0')}`),
    );
    const last = buildPage(many, { q: '', noRecipe: false, page: 99 });
    expect(last).toMatchObject({ total: PAGE_SIZE * 2 + 1, page: 3, pages: 3 });
    expect(last.items.map((i) => i.name)).toEqual(['item 050']);
    expect(buildPage(many, { q: '', noRecipe: false, page: 2 }).items).toHaveLength(PAGE_SIZE);
  });

  it('is one empty page for no matches', () => {
    expect(buildPage([], { q: '', noRecipe: false, page: 1 })).toEqual({
      items: [],
      total: 0,
      page: 1,
      pages: 1,
    });
  });
});

describe('keptReasons', () => {
  it.each([
    [{}, []],
    [{ aliases: 1 }, ['has 1 other wording of its own']],
    [{ aliases: 3, preferences: 2 }, ['has 3 other wordings of its own', 'is in 2 preferences']],
    [
      { preferences: 1, queueRows: 2, purchases: 1 },
      ['is in 1 preference', 'is on the grocery list', 'is in the purchase history'],
    ],
    [{ recipes: 5 }, []],
  ])('%j', (usage, expected) => {
    expect(keptReasons({ ...NONE, ...usage })).toEqual(expected);
  });
});
