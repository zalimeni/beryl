import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
const requireRole = vi.fn(async () => ({ userId: 'u1', role: 'editor' }));
vi.mock('../../../lib/auth/session', () => ({
  requireRole: (...a: unknown[]) => requireRole(...(a as [])),
}));
vi.mock('../../../lib/groceries/db', () => ({
  createGroceriesClient: vi.fn(),
  describeDbError: () => 'x',
}));
const setCatalogKind = vi.fn();
const setLineKinds = vi.fn();
vi.mock('../../../lib/groceries/review', () => ({
  setLineKinds: (...a: unknown[]) => setLineKinds(...a),
  loadReview: vi.fn(),
  saveCatalogKinds: vi.fn(),
  setCatalogKind: (...a: unknown[]) => setCatalogKind(...a),
}));
vi.mock('../../../lib/groceries/send', () => ({ sendGroceryLines: vi.fn() }));
const removeRecipeLine = vi.fn();
const restoreRecipeLines = vi.fn();
vi.mock('../../../lib/recipes/remove-line', () => ({
  removeRecipeLine: (...a: unknown[]) => removeRecipeLine(...a),
  restoreRecipeLines: (...a: unknown[]) => restoreRecipeLines(...a),
}));

const { setKindAlways, setKindForRecipe, removeLineFromRecipe, undoRemoveLine } =
  await import('./actions');

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('setKindAlways', () => {
  it.each(['pantry', 'whole', 'measured'] as const)('saves %s to the catalog', async (kind) => {
    setCatalogKind.mockResolvedValue(true);
    const res = await setKindAlways({ canonicalIngredientId: ID, kind });
    expect(res.status).toBe('ok');
    expect(setCatalogKind).toHaveBeenCalledWith(ID, kind);
    expect(revalidatePath).toHaveBeenCalledWith('/groceries/review');
  });

  it.each([
    ['bad input', { canonicalIngredientId: 'x', kind: 'whole' }, () => {}],
    [
      'no row',
      { canonicalIngredientId: ID, kind: 'whole' },
      () => setCatalogKind.mockResolvedValue(false),
    ],
    [
      'database error',
      { canonicalIngredientId: ID, kind: 'whole' },
      () => setCatalogKind.mockRejectedValue(new Error('x')),
    ],
  ])('errors on %s', async (_name, raw, arrange) => {
    arrange();
    expect((await setKindAlways(raw)).status).toBe('error');
  });

  it('asks for an admin or an editor', async () => {
    setCatalogKind.mockResolvedValue(true);
    await setKindAlways({ canonicalIngredientId: ID, kind: 'pantry' });
    expect(requireRole).toHaveBeenCalledWith(['admin', 'editor']);
  });
});

describe('setKindForRecipe', () => {
  const lines = [
    { position: 0, originalText: '1 head garlic' },
    { position: 1, originalText: '2 cloves garlic' },
  ];

  it('says saved when every line changed', async () => {
    setLineKinds.mockResolvedValue(2);
    expect(await setKindForRecipe({ recipeId: ID, lines, kind: 'pantry' })).toEqual({
      status: 'ok',
      message: 'Saved for this recipe.',
    });
    expect(revalidatePath).toHaveBeenCalledWith(`/recipes/${ID}`);
  });

  it('says plainly when only some lines changed', async () => {
    setLineKinds.mockResolvedValue(1);
    const res = await setKindForRecipe({ recipeId: ID, lines, kind: 'pantry' });
    expect(res).toEqual({
      status: 'ok',
      message:
        'Saved for 1 of 2 lines. The others had changed meanwhile. Reload the page and check them.',
    });
    // The lines that did change are on the page now, so it still refreshes.
    expect(revalidatePath).toHaveBeenCalledWith(`/recipes/${ID}`);
  });

  it('errors when no line changed, and refreshes nothing', async () => {
    setLineKinds.mockResolvedValue(0);
    const res = await setKindForRecipe({ recipeId: ID, lines, kind: 'pantry' });
    expect(res.status).toBe('error');
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('clears with a null kind', async () => {
    setLineKinds.mockResolvedValue(2);
    const res = await setKindForRecipe({ recipeId: ID, lines, kind: null });
    expect(setLineKinds).toHaveBeenCalledWith(ID, lines, null);
    expect(res).toEqual({ status: 'ok', message: 'Cleared for this recipe.' });
  });
});

describe('removeLineFromRecipe and undoRemoveLine', () => {
  it('removes, returns the Undo text, and refreshes the recipe too', async () => {
    const removed = { position: 2, originalText: 'zzz', buyAs: 'pantry' };
    removeRecipeLine.mockResolvedValue({ ok: true, value: { undoText: 'before', removed } });
    const res = await removeLineFromRecipe({ recipeId: ID, position: 2, originalText: 'zzz' });
    expect(res).toMatchObject({ status: 'ok', undoText: 'before', removed, recipeId: ID });
    expect(removeRecipeLine).toHaveBeenCalledWith(ID, 2, 'zzz');
    expect(revalidatePath).toHaveBeenCalledWith(`/recipes/${ID}`);
  });

  it('passes a failure on', async () => {
    removeRecipeLine.mockResolvedValue({ ok: false, message: 'gone' });
    expect(await removeLineFromRecipe({ recipeId: ID, position: 2, originalText: 'zzz' })).toEqual({
      status: 'error',
      message: 'gone',
    });
  });

  it('refuses bad input without saving', async () => {
    expect((await removeLineFromRecipe({ recipeId: 'x' })).status).toBe('error');
    expect(removeRecipeLine).not.toHaveBeenCalled();
  });

  it('puts the lines back', async () => {
    restoreRecipeLines.mockResolvedValue({ ok: true, value: undefined });
    const res = await undoRemoveLine({ recipeId: ID, text: 'before' });
    expect(res.status).toBe('ok');
    expect(restoreRecipeLines).toHaveBeenCalledWith(ID, 'before', undefined);
  });

  it('passes the removed line on, so Undo restores its kind', async () => {
    restoreRecipeLines.mockResolvedValue({ ok: true, value: undefined });
    const removed = { position: 1, originalText: 'garlic', buyAs: 'pantry' };
    await undoRemoveLine({ recipeId: ID, text: 'before', removed });
    expect(restoreRecipeLines).toHaveBeenCalledWith(ID, 'before', removed);
  });
});
