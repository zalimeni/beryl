import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const eqs: [string, string, unknown][] = [];

/** A chainable stand-in for the Supabase query builder that records `eq`. */
function builder(table: string) {
  const q: Record<string, unknown> = {
    select: () => q,
    in: () => q,
    contains: () => q,
    order: () => q,
    eq: (column: string, value: unknown) => {
      eqs.push([table, column, value]);
      return q;
    },
    then: (resolve: (r: unknown) => unknown) => resolve({ data: [], error: null }),
  };
  return q;
}

vi.mock('./db', () => ({
  createGroceriesClient: async () => ({ from: (table: string) => builder(table) }),
}));

beforeEach(() => {
  eqs.length = 0;
});

describe('loadReview and text lines', () => {
  it('reads only lines that are ingredients, so "Not an ingredient" lines are never bought', async () => {
    const { loadReview } = await import('./review');
    await loadReview(['3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b']);
    expect(eqs).toContainEqual(['recipe_ingredients', 'kind', 'ingredient']);
  });
});
