import { buildGroceryDraft } from '@beryl/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const updates: { values: unknown; filters: [string, unknown][] }[] = [];
let tables: Record<string, unknown[]> = {};
let updateRows: unknown[] = [{ id: 'row' }];

/** A chainable stand-in for the Supabase query builder. */
function builder(table: string) {
  const filters: [string, unknown][] = [];
  let values: unknown;
  const q: Record<string, unknown> = {
    select: () => q,
    in: () => q,
    contains: () => q,
    order: () => q,
    update: (v: unknown) => {
      values = v;
      return q;
    },
    eq: (column: string, value: unknown) => {
      filters.push([column, value]);
      return q;
    },
    then: (resolve: (r: unknown) => unknown) => {
      if (values !== undefined) {
        updates.push({ values, filters });
        return resolve({ data: updateRows, error: null });
      }
      return resolve({ data: tables[table] ?? [], error: null });
    },
  };
  return q;
}

vi.mock('./db', () => ({
  createGroceriesClient: async () => ({ from: (table: string) => builder(table) }),
}));

const RECIPE = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const GARLIC = '4f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

beforeEach(() => {
  updates.length = 0;
  updateRows = [{ id: 'row' }];
  tables = {
    recipes: [{ id: RECIPE, title: 'Aioli', steps: [] }],
    grocery_queue: [],
    recipe_ingredients: [
      {
        recipe_id: RECIPE,
        position: 0,
        section: null,
        canonical_ingredient_id: GARLIC,
        item: 'garlic',
        original_text: '1 head garlic',
        quantity: 1,
        quantity_max: null,
        unit: 'head',
        buy_as: 'pantry',
        canonical_ingredients: { name: 'garlic', buy_as: 'measured' },
      },
      {
        recipe_id: RECIPE,
        position: 1,
        section: null,
        canonical_ingredient_id: GARLIC,
        item: 'garlic',
        original_text: '2 cloves garlic',
        quantity: 2,
        quantity_max: null,
        unit: 'clove',
        buy_as: null,
        canonical_ingredients: { name: 'garlic', buy_as: 'measured' },
      },
    ],
  };
});

describe('loadReview and the per-line kind (#304)', () => {
  it('loads each line override into lineBuyAs, next to the catalog kind', async () => {
    const { loadReview } = await import('../../lib/groceries/review');
    const data = await loadReview([RECIPE]);
    expect(data.lines.map((l) => [l.buyAs, l.lineBuyAs])).toEqual([
      ['measured', 'pantry'],
      ['measured', null],
    ]);
  });

  it('gives the draft the override for that recipe, not the catalog kind', async () => {
    const { loadReview } = await import('../../lib/groceries/review');
    const data = await loadReview([RECIPE]);
    const draft = buildGroceryDraft(data.lines.slice(0, 1), []);
    expect(draft.map((g) => g.buyAs)).toEqual(['pantry']);
  });
});

describe('setLineKinds', () => {
  it('updates each named line, matched on recipe, position, and text', async () => {
    const { setLineKinds } = await import('../../lib/groceries/review');
    const changed = await setLineKinds(
      RECIPE,
      [
        { position: 0, originalText: '1 head garlic' },
        { position: 1, originalText: '2 cloves garlic' },
      ],
      'pantry',
    );
    expect(changed).toBe(2);
    expect(updates).toEqual([
      {
        values: { buy_as: 'pantry' },
        filters: [
          ['recipe_id', RECIPE],
          ['position', 0],
          ['original_text', '1 head garlic'],
        ],
      },
      {
        values: { buy_as: 'pantry' },
        filters: [
          ['recipe_id', RECIPE],
          ['position', 1],
          ['original_text', '2 cloves garlic'],
        ],
      },
    ]);
  });

  it('counts nothing when no line matches the text', async () => {
    updateRows = [];
    const { setLineKinds } = await import('../../lib/groceries/review');
    expect(await setLineKinds(RECIPE, [{ position: 0, originalText: 'old' }], 'whole')).toBe(0);
  });
});
