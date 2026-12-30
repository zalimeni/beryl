import { describe, expect, it } from 'vitest';
import { chosenLinks, closeReview, mergeReview, summaryLines } from './review';
import type { RunReport } from './run';

const report = (over: Partial<RunReport> = {}): RunReport => ({
  imported: [],
  noRecipe: [],
  noRecipeByMessage: [],
  failed: [],
  replaced: 0,
  unchanged: 0,
  kept: 0,
  asked: [],
  unread: [],
  skipped: 0,
  needCheck: 0,
  nextStart: null,
  total: 0,
  ...over,
});

const asked = [
  { url: 'https://www.instagram.com/p/AAA/', recipeId: 'a', title: 'A' },
  { url: 'https://www.instagram.com/p/BBB/', recipeId: 'b', title: 'B' },
];

describe('chosenLinks', () => {
  it.each<[string, Record<string, 'replace' | 'keep'>, string[]]>([
    ['nothing chosen means keep mine', {}, []],
    ['one replace', { a: 'replace' }, ['https://www.instagram.com/p/AAA/']],
    [
      'replace all',
      { a: 'replace', b: 'replace' },
      ['https://www.instagram.com/p/AAA/', 'https://www.instagram.com/p/BBB/'],
    ],
    ['keep all', { a: 'keep', b: 'keep' }, []],
  ])('%s', (_name, choices, expected) => {
    expect(chosenLinks(asked, choices)).toEqual(expected);
  });
});

describe('mergeReview', () => {
  it('moves replaced and up to date recipes out of kept, and closes the list', () => {
    const first = report({ kept: 3, replaced: 2, asked: [...asked, asked[0]!] });
    const merged = mergeReview(first, report({ replaced: 1, unchanged: 1 }));
    expect(merged).toMatchObject({ kept: 1, replaced: 3, unchanged: 1, asked: [] });
  });

  it('keeps a recipe that could not be read again as kept', () => {
    const first = report({ kept: 2, asked });
    const pass = report({ replaced: 1, unread: [{ url: 'u', reason: 'timeout' }] });
    expect(mergeReview(first, pass)).toMatchObject({ kept: 1, unread: [{ url: 'u' }] });
  });

  it('never goes below zero', () => {
    expect(mergeReview(report({ kept: 0 }), report({ replaced: 2 })).kept).toBe(0);
  });
});

describe('closeReview', () => {
  it('only closes the list', () => {
    expect(closeReview(report({ kept: 2, asked }))).toMatchObject({ kept: 2, asked: [] });
  });
});

describe('summaryLines', () => {
  it.each<[string, Partial<RunReport>, string[]]>([
    ['nothing', {}, ['New: 0 recipes.']],
    [
      'all counts',
      {
        imported: [{ url: 'u', id: 'i', title: 't', from: 'caption' }],
        replaced: 2,
        kept: 1,
        unchanged: 4,
        skipped: 1,
      },
      [
        'New: 1 recipe.',
        'Replaced from Instagram: 2 recipes.',
        'Kept, because you edited it: 1 recipe.',
        'Already up to date: 4 recipes.',
        'Skipped 1 that match more than one saved recipe.',
      ],
    ],
    ['several kept', { kept: 3 }, ['New: 0 recipes.', 'Kept, because you edited them: 3 recipes.']],
  ])('%s', (_name, over, expected) => {
    expect(summaryLines(report(over))).toEqual(expected);
  });
});
