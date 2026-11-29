import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const getRecipe = vi.fn();
const saveRecipe = vi.fn();
vi.mock('./queries', () => ({
  getRecipe: (...a: unknown[]) => getRecipe(...a),
  loadCatalog: async () => [],
}));
vi.mock('./mutations', () => ({ saveRecipe: (...a: unknown[]) => saveRecipe(...a) }));

const { removeRecipeLine, restoreRecipeLines } = await import('./remove-line');

const RECIPE = {
  title: 'Aioli',
  source_name: null,
  source_url: null,
  servings: null,
  active_minutes: null,
  unattended_minutes: null,
  role: 'dinner',
  status: 'keep',
  notes: null,
  steps: [],
  tags: [],
  courses: [],
  exclude_from_fixtures: false,
};

const line = (position: number, original_text: string, buy_as: string | null) => ({
  position,
  section: null,
  original_text,
  buy_as,
});

const rowsSent = () =>
  (saveRecipe.mock.calls[0]![2] as { original_text: string; buyAs?: string | null }[]).map((r) => ({
    text: r.original_text,
    buyAs: r.buyAs,
    has: 'buyAs' in r,
  }));

beforeEach(() => {
  vi.clearAllMocks();
  saveRecipe.mockResolvedValue({ ok: true, value: 'id' });
});

describe('removeRecipeLine', () => {
  it('returns the removed line with its kind, for Undo', async () => {
    getRecipe.mockResolvedValue({
      recipe: RECIPE,
      ingredients: [line(0, '2 onions', null), line(1, '1 head garlic', 'pantry')],
    });
    const res = await removeRecipeLine('r1', 1, '1 head garlic');
    expect(res).toEqual({
      ok: true,
      value: {
        undoText: '2 onions\n1 head garlic',
        removed: { position: 1, originalText: '1 head garlic', buyAs: 'pantry' },
      },
    });
  });

  it('sends buyAs for every line that stays, so identical lines keep their own kind', async () => {
    getRecipe.mockResolvedValue({
      recipe: RECIPE,
      ingredients: [line(0, 'garlic', 'pantry'), line(1, 'garlic', 'whole')],
    });
    await removeRecipeLine('r1', 0, 'garlic');
    expect(rowsSent()).toEqual([{ text: 'garlic', buyAs: 'whole', has: true }]);
  });
});

describe('restoreRecipeLines', () => {
  it('puts the removed line kind back and keeps the others', async () => {
    // The recipe now has one garlic (whole). Undo brings back the first (pantry).
    getRecipe.mockResolvedValue({ recipe: RECIPE, ingredients: [line(0, 'garlic', 'whole')] });
    const res = await restoreRecipeLines('r1', 'Ingredients:\ngarlic\ngarlic', {
      position: 0,
      originalText: 'garlic',
      buyAs: 'pantry',
    });
    expect(res.ok).toBe(true);
    expect(rowsSent()).toEqual([
      { text: 'garlic', buyAs: 'pantry', has: true },
      { text: 'garlic', buyAs: 'whole', has: true },
    ]);
  });

  it('sends no buyAs at all when it is not told which line came out', async () => {
    getRecipe.mockResolvedValue({ recipe: RECIPE, ingredients: [line(0, 'garlic', 'whole')] });
    await restoreRecipeLines('r1', 'Ingredients:\ngarlic');
    expect(rowsSent().every((r) => !r.has)).toBe(true);
  });

  it('passes a missing recipe on', async () => {
    getRecipe.mockResolvedValue(null);
    expect(await restoreRecipeLines('r1', 'x')).toEqual({
      ok: false,
      message: 'That recipe was not found.',
    });
  });
});
