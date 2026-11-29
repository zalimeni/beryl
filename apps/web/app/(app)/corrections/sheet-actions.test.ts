import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const order: string[] = [];
const matchLine = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => {
  order.push('match');
  return { ok: true as const, value: { alsoMatched: 3 } };
});
const saveSheetLine = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => {
  order.push('save');
  return { ok: true as const, value: undefined };
});

vi.mock('../../../lib/auth/session', () => ({ requireRole: async () => undefined }));
vi.mock('../../../lib/attention/mutations', () => ({
  findIngredient: async () => ({ ok: true, value: { id: 'ing-1', name: 'sumac' } }),
  matchLine: (...args: unknown[]) => matchLine(...args),
}));
vi.mock('../../../lib/corrections/line-sheet-server', () => ({
  loadLineExtras: vi.fn(),
  saveSheetLine: (...args: unknown[]) => saveSheetLine(...args),
  splitLine: vi.fn(),
}));
vi.mock('../../../lib/feedback/share-offer', () => ({
  recipeOfFlaggedLine: async () => {
    // As in the database: once the match has run, the line is no longer flagged.
    order.push('flagged');
    return order.includes('match') ? null : 'recipe-1';
  },
  shareOfferFor: async (recipe: string | null) => recipe,
}));
vi.mock('../../../lib/recipes/db', () => ({ createRecipesClient: vi.fn() }));
vi.mock('../../../lib/recipes/queries', () => ({ loadCatalog: vi.fn() }));

const { saveSheetAction } = await import('./sheet-actions');

const line = '11111111-1111-4111-8111-111111111111';
const values = { amount: '2', unit: 'tbsp', ingredient: 'sumac', note: '', buyAs: '' };

beforeEach(() => {
  order.length = 0;
  matchLine.mockClear();
  saveSheetLine.mockClear();
});

describe('saveSheetAction on a new wording', () => {
  it('remembers the wording first, then saves the line, and counts the other lines', async () => {
    const result = await saveSheetAction({
      line,
      values,
      includeBuyAs: true,
      rememberWording: true,
    });
    expect(order).toEqual(['flagged', 'match', 'save']);
    expect(matchLine).toHaveBeenCalledWith(line, { id: 'ing-1', name: 'sumac' }, true);
    expect(result).toEqual({
      status: 'success',
      message: 'Saved. The line is fixed, and 3 other lines now match.',
      shareRecipeId: 'recipe-1',
    });
  });

  it('says "1 other line now matches" for one', async () => {
    matchLine.mockImplementationOnce(async () => ({ ok: true, value: { alsoMatched: 1 } }));
    const result = await saveSheetAction({
      line,
      values,
      includeBuyAs: true,
      rememberWording: true,
    });
    expect(result).toMatchObject({
      message: 'Saved. The line is fixed, and 1 other line now matches.',
    });
  });

  it.each([
    ['not asked', { rememberWording: false }, values],
    ['asked, with no ingredient', { rememberWording: true }, { ...values, ingredient: '' }],
  ])('does not match other lines when %s', async (_name, extra, fields) => {
    const result = await saveSheetAction({
      line,
      values: fields,
      includeBuyAs: true,
      ...extra,
    });
    expect(matchLine).not.toHaveBeenCalled();
    expect(result).toEqual({
      status: 'success',
      message: 'Saved. The line is fixed.',
      shareRecipeId: 'recipe-1',
    });
  });
});
