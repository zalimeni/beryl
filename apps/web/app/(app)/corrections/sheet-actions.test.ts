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
const findIngredient = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const addCatalogIngredient = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const markNotIngredient = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const makeHeading = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('../../../lib/corrections/new-ingredient', () => ({
  addCatalogIngredient: (...args: unknown[]) => addCatalogIngredient(...args),
}));
vi.mock('../../../lib/corrections/text-lines', () => ({
  markNotIngredient: (...args: unknown[]) => markNotIngredient(...args),
}));
vi.mock('../../../lib/attention/mutations', () => ({
  findIngredient: (...args: unknown[]) => findIngredient(...args),
  matchLine: (...args: unknown[]) => matchLine(...args),
}));
vi.mock('../../../lib/corrections/line-sheet-server', () => ({
  loadLineExtras: vi.fn(),
  saveSheetLine: (...args: unknown[]) => saveSheetLine(...args),
  makeHeading: (...args: unknown[]) => makeHeading(...args),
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

const { saveSheetAction, setKindSheetAction } = await import('./sheet-actions');

const line = '11111111-1111-4111-8111-111111111111';
const values = { amount: '2', unit: 'tbsp', ingredient: 'sumac', note: '', buyAs: '' };

beforeEach(() => {
  order.length = 0;
  matchLine.mockClear();
  saveSheetLine.mockClear();
  findIngredient.mockReset();
  findIngredient.mockResolvedValue({ ok: true, value: { id: 'ing-1', name: 'sumac' } });
  addCatalogIngredient.mockReset();
  markNotIngredient.mockReset();
  markNotIngredient.mockResolvedValue({ ok: true, value: undefined });
  makeHeading.mockReset();
  makeHeading.mockResolvedValue({ ok: true, value: undefined });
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

describe('saveSheetAction with a name that is not in the catalog', () => {
  const unknown = { ...values, ingredient: 'sweet sumac' };
  const adding = { foodGroup: 'herb_spice', shelfLife: 'long_life', buyAs: 'pantry' };

  beforeEach(() => {
    findIngredient.mockResolvedValue({ ok: true, value: null });
    addCatalogIngredient.mockResolvedValue({
      ok: true,
      value: { id: 'ing-9', name: 'sweet sumac' },
    });
  });

  it('offers to add the name, and saves nothing', async () => {
    const result = await saveSheetAction({ line, values: unknown, includeBuyAs: true });
    expect(result).toMatchObject({ status: 'error', newIngredient: 'sweet sumac' });
    expect(addCatalogIngredient).not.toHaveBeenCalled();
    expect(saveSheetLine).not.toHaveBeenCalled();
  });

  it('adds it with the chosen kind, then saves the line with it', async () => {
    const result = await saveSheetAction({
      line,
      values: unknown,
      includeBuyAs: true,
      newIngredient: adding,
    });
    expect(result).toMatchObject({ status: 'success' });
    expect(addCatalogIngredient).toHaveBeenCalledWith({
      name: 'sweet sumac',
      foodGroup: 'herb_spice',
      shelfLife: 'long_life',
      buyAs: 'pantry',
    });
    expect(saveSheetLine).toHaveBeenCalledWith(line, expect.anything(), 'ing-9', expect.anything());
  });

  it('stores no kind when the person is not sure', async () => {
    await saveSheetAction({
      line,
      values: unknown,
      includeBuyAs: true,
      newIngredient: { ...adding, buyAs: '' },
    });
    expect(addCatalogIngredient).toHaveBeenCalledWith(expect.objectContaining({ buyAs: null }));
  });

  it.each([
    ['a food group that is not listed', { ...adding, foodGroup: 'meat' }],
    ['a kind that is not listed', { ...adding, buyAs: 'sometimes' }],
  ])('refuses %s', async (_name, newIngredient) => {
    const result = await saveSheetAction({
      line,
      values: unknown,
      includeBuyAs: true,
      newIngredient,
    });
    expect(result.status).toBe('error');
    expect(addCatalogIngredient).not.toHaveBeenCalled();
    expect(saveSheetLine).not.toHaveBeenCalled();
  });

  it('shows the error and saves nothing when adding fails', async () => {
    addCatalogIngredient.mockResolvedValue({
      ok: false,
      message: 'You do not have permission to do that.',
    });
    const result = await saveSheetAction({
      line,
      values: unknown,
      includeBuyAs: true,
      newIngredient: adding,
    });
    expect(result).toMatchObject({
      status: 'error',
      message: 'You do not have permission to do that.',
    });
    expect(saveSheetLine).not.toHaveBeenCalled();
  });
});

describe('setKindSheetAction', () => {
  it('marks a line as not an ingredient, for any ingredient line', async () => {
    const result = await setKindSheetAction({ line, kind: 'text' });
    expect(markNotIngredient).toHaveBeenCalledWith(line, { onlyToFix: false });
    expect(result).toMatchObject({ status: 'success' });
  });

  it('makes a line a heading', async () => {
    const result = await setKindSheetAction({ line, kind: 'heading' });
    expect(makeHeading).toHaveBeenCalledWith(line);
    expect(result).toMatchObject({ status: 'success' });
  });

  it('shows the message when it cannot', async () => {
    makeHeading.mockResolvedValue({ ok: false, message: 'That line cannot be a heading.' });
    expect(await setKindSheetAction({ line, kind: 'heading' })).toMatchObject({
      status: 'error',
      message: 'That line cannot be a heading.',
    });
  });

  it.each([['ingredient'], ['delete'], [undefined]])('refuses the kind %s', async (kind) => {
    const result = await setKindSheetAction({ line, kind });
    expect(result.status).toBe('error');
    expect(markNotIngredient).not.toHaveBeenCalled();
    expect(makeHeading).not.toHaveBeenCalled();
  });

  it('refuses a line that is not an id', async () => {
    expect((await setKindSheetAction({ line: 'x', kind: 'text' })).status).toBe('error');
  });
});
