import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const inserted: unknown[] = [];
let insertResult: { data: unknown; error: { code?: string; message: string } | null } = {
  data: null,
  error: null,
};
const findIngredient = vi.fn();

vi.mock('../recipes/db', () => ({
  PG_INSUFFICIENT_PRIVILEGE: '42501',
  PG_NO_DATA_FOUND: 'P0002',
  createRecipesClient: async () => ({
    from: () => ({
      insert: (row: unknown) => {
        inserted.push(row);
        return { select: () => ({ single: async () => insertResult }) };
      },
    }),
  }),
}));
vi.mock('../attention/mutations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../attention/mutations')>()),
  findIngredient: (...args: unknown[]) => findIngredient(...args),
}));

const input = {
  name: 'sumac',
  foodGroup: 'herb_spice',
  shelfLife: 'long_life',
  buyAs: 'pantry',
} as const;

beforeEach(() => {
  inserted.length = 0;
  findIngredient.mockReset();
  insertResult = { data: { id: 'ing-1', name: 'sumac' }, error: null };
});

describe('addCatalogIngredient', () => {
  it('adds the ingredient with its group, shelf life, and kind', async () => {
    const { addCatalogIngredient } = await import('./new-ingredient');
    expect(await addCatalogIngredient(input)).toEqual({
      ok: true,
      value: { id: 'ing-1', name: 'sumac' },
    });
    expect(inserted).toEqual([
      { name: 'sumac', food_group: 'herb_spice', shelf_life_class: 'long_life', buy_as: 'pantry' },
    ]);
  });

  it('uses the ingredient that someone added a moment ago', async () => {
    insertResult = { data: null, error: { code: '23505', message: 'duplicate' } };
    findIngredient.mockResolvedValue({ ok: true, value: { id: 'ing-2', name: 'sumac' } });
    const { addCatalogIngredient } = await import('./new-ingredient');
    expect(await addCatalogIngredient(input)).toEqual({
      ok: true,
      value: { id: 'ing-2', name: 'sumac' },
    });
  });

  it('says plainly when the person may not add ingredients', async () => {
    insertResult = { data: null, error: { code: '42501', message: 'denied' } };
    const { addCatalogIngredient } = await import('./new-ingredient');
    expect(await addCatalogIngredient(input)).toEqual({
      ok: false,
      message: 'You do not have permission to do that.',
    });
  });
});
