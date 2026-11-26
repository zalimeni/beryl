import { describe, expect, it } from 'vitest';
import { editDistance, searchCatalog, type SearchEntry } from './search';

const entries: SearchEntry[] = [
  { id: 'chopped', name: 'chopped', aliases: [] },
  { id: 'tomato', name: 'tomato', aliases: ['tomatoes', 'plum tomato'] },
  { id: 'cilantro', name: 'cilantro', aliases: ['coriander', 'fresh coriander'] },
  { id: 'courgette', name: 'courgette', aliases: ['zucchini'] },
  { id: 'chickpea', name: 'chickpea', aliases: ['garbanzo bean'] },
  { id: 'tomato-paste', name: 'tomato paste', aliases: ['tomato puree'] },
  { id: 'chopped-tomato', name: 'chopped tomato', aliases: [] },
];

const ids = (query: string) => searchCatalog(entries, query).map((hit) => hit.id);

describe('editDistance', () => {
  it.each([
    ['', '', 0],
    ['abc', 'abc', 0],
    ['abc', 'abd', 1],
    ['abc', 'acb', 1],
    ['kitten', 'sitting', 3],
    ['', 'ab', 2],
  ])('%j to %j is %i', (a, b, expected) => {
    expect(editDistance(a, b)).toBe(expected);
  });
});

describe('searchCatalog', () => {
  it.each([
    ['chopped', ['chopped', 'chopped-tomato']],
    ['chop', ['chopped', 'chopped-tomato']],
    ['choped', ['chopped', 'chopped-tomato']],
    ['CHOPPED', ['chopped', 'chopped-tomato']],
    ['zuchini', ['courgette']],
    ['coriander', ['cilantro']],
    ['garbanzo', ['chickpea']],
    ['tomatoe', ['tomato', 'tomato-paste', 'chopped-tomato']],
    ['paste tomato', ['tomato-paste']],
    ['tomato puree', ['tomato-paste']],
    ['  ', []],
    ['xyz', []],
    ['to', ['tomato', 'tomato-paste', 'chopped-tomato']],
  ])('query %j finds %j', (query, expected) => {
    expect(ids(query)).toEqual(expected);
  });

  it('ranks an exact name first, then a start, then a part', () => {
    const list: SearchEntry[] = [
      { id: 'part', name: 'unsalted butter', aliases: [] },
      { id: 'start', name: 'butter beans', aliases: [] },
      { id: 'exact', name: 'butter', aliases: [] },
    ];
    expect(searchCatalog(list, 'butter').map((hit) => hit.id)).toEqual(['exact', 'start', 'part']);
  });

  it('reports the wording that matched', () => {
    expect(searchCatalog(entries, 'zucchini')[0]).toMatchObject({
      id: 'courgette',
      matched: 'zucchini',
    });
  });

  it('breaks ties by shorter name, then A to Z', () => {
    const list: SearchEntry[] = [
      { id: 'b', name: 'beta salt', aliases: [] },
      { id: 'a', name: 'alfa salt', aliases: [] },
      { id: 'c', name: 'salt', aliases: [] },
    ];
    expect(searchCatalog(list, 'salt').map((hit) => hit.id)).toEqual(['c', 'a', 'b']);
  });
});
