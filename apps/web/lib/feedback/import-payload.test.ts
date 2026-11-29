import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const calls: { table: string; filters: [string, unknown][] }[] = [];

// A chainable stand-in for the query builder that records each filter.
function builder(table: string) {
  const call = { table, filters: [] as [string, unknown][] };
  calls.push(call);
  const result =
    table === 'recipes'
      ? { id: 'r1', title: 'Pie', exclude_from_fixtures: false }
      : table === 'recipe_sources'
        ? null
        : [];
  const chain: Record<string, unknown> = {
    select: () => chain,
    order: () => chain,
    limit: () => chain,
    eq: (column: string, value: unknown) => {
      call.filters.push([column, value]);
      return chain;
    },
    maybeSingle: () => Promise.resolve({ data: result, error: null }),
    then: (resolve: (value: unknown) => void) => resolve({ data: result, error: null }),
  };
  return chain;
}

vi.mock('../recipes/db', () => ({ createRecipesClient: async () => ({ from: builder }) }));

import { buildImportPayload } from './import-payload';

const RECIPE = '00000000-0000-4000-8000-0000000000f1';
const ITEM = '00000000-0000-4000-8000-0000000000a1';

const failureFilters = () =>
  calls.filter((c) => c.table === 'attention_items').flatMap((c) => c.filters);

beforeEach(() => {
  calls.length = 0;
});

describe('buildImportPayload failures', () => {
  it.each([
    [
      'one item of a recipe',
      RECIPE,
      ITEM,
      [
        ['recipe_id', RECIPE],
        ['id', ITEM],
      ],
    ],
    ['one item with no recipe', null, ITEM, [['id', ITEM]]],
    ['a recipe, no item', RECIPE, null, [['recipe_id', RECIPE]]],
    ['a batch report', null, null, []],
  ] as const)('filters for %s', async (_name, recipeId, itemId, expected) => {
    const built = await buildImportPayload('import_problem', recipeId, itemId);
    expect(built.ok).toBe(true);
    expect(failureFilters().filter(([c]) => c !== 'kind')).toEqual(expected);
  });
});
