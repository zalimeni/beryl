// A recipe the connector added or changed has `edited_at` and stays
// unreviewed. Imports must ask before they replace it, and "Re-read titles"
// must leave it alone.

import { describe, expect, it, vi } from 'vitest';

const filters: [string, unknown][] = [];

vi.mock('server-only', () => ({}));
vi.mock('../recipes/db', () => ({
  createRecipesClient: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      in: () => query,
      not: () => query,
      order: () => query,
      is: (column: string, value: unknown) => {
        filters.push([column, value]);
        return query;
      },
      range: async () => ({ data: [], error: null }),
      then: (done: (result: object) => void) => done({ data: [], error: null }),
    };
    return { from: () => query };
  },
}));

const { rereadInstagramTitles } = await import('../instagram/retitle-db');
const { EXISTING_COLUMNS, toExisting } = await import('../recipes/import/existing');
const { isEdited, needsAsk } = await import('../recipes/import/replace');

describe('a recipe with edited_at', () => {
  it('is edited, so a link import and a bulk import ask', async () => {
    expect(EXISTING_COLUMNS).toContain('edited_at');
    const [existing] = await toExisting([
      {
        id: 'r1',
        created_at: '2026-11-01T10:00:00Z',
        reviewed_at: null,
        edited_at: '2026-11-01T10:00:00Z',
      } as never,
    ]);
    expect(isEdited(existing!)).toBe(true);
    expect(needsAsk(existing!)).toBe(true);
  });

  it('is left out of "Re-read titles"', async () => {
    await rereadInstagramTitles();
    expect(filters).toContainEqual(['recipes.edited_at', null]);
  });
});
