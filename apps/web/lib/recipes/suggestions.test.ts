import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VISIBLE_RECIPES_OR } from '@beryl/core';

vi.mock('server-only', () => ({}));

interface Call {
  table: string;
  or: string[];
  in: [string, unknown[]][];
}
let calls: Call[] = [];
let recipeRows: unknown[] = [];
let lineRows: unknown[] = [];

/** A stand-in for the builder: records the filters and returns fixed rows. */
function fakeQuery(table: string) {
  const call: Call = { table, or: [], in: [] };
  calls.push(call);
  const query = {
    select: () => query,
    or: (rule: string) => {
      call.or.push(rule);
      return query;
    },
    in: (column: string, values: unknown[]) => {
      call.in.push([column, values]);
      return query;
    },
    order: () => query,
    range: () =>
      Promise.resolve({ data: table === 'recipe_list' ? recipeRows : lineRows, error: null }),
  };
  return query;
}

vi.mock('./db', () => ({ createRecipesClient: () => Promise.resolve({ from: fakeQuery }) }));

import { loadVocabulary } from './suggestions';

beforeEach(() => {
  calls = [];
  recipeRows = [
    { id: 'a', title: 'Leek pie', tags: ['Comfort'], courses: ['dinner'] },
    { id: 'b', title: 'Chicken soup', tags: [], courses: [] },
  ];
  lineRows = [
    { id: 'l1', recipe_id: 'a', canonical_ingredients: { name: 'chicken thighs' } },
    { id: 'l2', recipe_id: 'hidden', canonical_ingredients: { name: 'truffle' } },
    { id: 'l3', recipe_id: 'b', canonical_ingredients: null },
  ];
});

describe('loadVocabulary', () => {
  it('reads only recipes the list shows, with the same hiding rule and statuses', async () => {
    await loadVocabulary();
    const list = calls.find((call) => call.table === 'recipe_list')!;
    expect(list.or).toEqual([VISIBLE_RECIPES_OR]);
    expect(list.in).toEqual([['status', ['to_try', 'keep']]]);
  });

  it('suggests words, tags, and courses, and nothing from a recipe that is not listed', async () => {
    const vocabulary = await loadVocabulary();
    const texts = vocabulary.map((entry) => `${entry.kind}:${entry.text}`);
    expect(texts).toEqual(
      expect.arrayContaining([
        'word:leek',
        'word:chicken',
        'word:thighs',
        'tag:comfort',
        'course:dinner',
      ]),
    );
    expect(texts).not.toContain('word:truffle');
  });
});
