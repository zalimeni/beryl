import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../lib/auth/session', () => ({
  requireRole: async () => ({ userId: 'u1', role: 'editor' }),
}));
vi.mock('../../../lib/groceries/db', () => ({
  createGroceriesClient: vi.fn(),
  describeDbError: () => 'x',
}));
const loadReview = vi.fn();
const saveCatalogKinds = vi.fn();
vi.mock('../../../lib/groceries/review', () => ({
  loadReview: (...a: unknown[]) => loadReview(...a),
  saveCatalogKinds: (...a: unknown[]) => saveCatalogKinds(...a),
}));
const sendGroceryLines = vi.fn();
vi.mock('../../../lib/groceries/send', () => ({
  sendGroceryLines: (...a: unknown[]) => sendGroceryLines(...a),
}));

const { sendReview } = await import('./actions');

const A = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const lineRow = {
  recipeId: A,
  recipeTitle: 'Chilli',
  position: 0,
  canonicalIngredientId: 'onion',
  ingredientName: 'onion',
  item: 'onion',
  originalText: 'x',
  quantity: 2,
  quantityMax: null,
  unit: null,
  buyAs: 'measured',
  reviewReason: null,
};
const pendingOpen = {
  id: 'o1',
  status: 'pending',
  canonicalIngredientId: 'onion',
  itemNorm: 'onion',
  buyAs: 'measured',
  amounts: [{ quantity: 3, unit: null }],
  amountText: '3',
};
const input = { recipeIds: [A], picks: [], choices: {} };

beforeEach(() => {
  loadReview.mockReset();
  saveCatalogKinds.mockReset().mockResolvedValue(0);
  sendGroceryLines.mockReset();
});

describe('sendReview', () => {
  it('refuses a second send while one runs, and allows one after', async () => {
    let release: () => void = () => {};
    loadReview.mockImplementation(
      () =>
        new Promise((r) => {
          release = () =>
            r({ recipes: [{ id: A, title: 'Chilli' }], lines: [lineRow], openLines: [] });
        }),
    );
    sendGroceryLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    const first = sendReview(input);
    await vi.waitFor(() => expect(loadReview).toHaveBeenCalledTimes(1));
    const second = await sendReview(input);
    expect(second).toMatchObject({
      status: 'error',
      message: expect.stringContaining('already running'),
    });
    release();
    expect(await first).toMatchObject({ status: 'sent', queued: 1 });
    expect(sendGroceryLines).toHaveBeenCalledTimes(1);
    loadReview.mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [lineRow],
      openLines: [],
    });
    expect(await sendReview(input)).toMatchObject({ status: 'sent' });
  });

  it.each([['a failed send', { ok: false, message: 'Something went wrong. Try again.' }]])(
    'frees the guard after %s, and reads the open lines again on retry',
    async (_n, failure) => {
      loadReview.mockResolvedValueOnce({
        recipes: [{ id: A, title: 'Chilli' }],
        lines: [lineRow],
        openLines: [],
      });
      sendGroceryLines.mockResolvedValueOnce(failure);
      expect(await sendReview(input)).toMatchObject({ status: 'error' });
      // Meanwhile another send made a pending line. The retry sees it and merges.
      loadReview.mockResolvedValueOnce({
        recipes: [{ id: A, title: 'Chilli' }],
        lines: [lineRow],
        openLines: [pendingOpen],
      });
      sendGroceryLines.mockResolvedValueOnce({ ok: true, queued: 0, merged: 1, skipped: 0 });
      expect(await sendReview(input)).toMatchObject({ status: 'sent', merged: 1 });
      expect(loadReview).toHaveBeenCalledTimes(2);
      expect(sendGroceryLines.mock.calls[1]?.[0]).toMatchObject([
        { mergeInto: 'o1', amountText: '5', amounts: [{ quantity: 5, unit: null }] },
      ]);
    },
  );

  it.each([
    ['bad input', { recipeIds: [] }, /not valid/],
    ['a ticked "Not sure"', input, /Pick a kind/],
  ])('refuses %s and sends nothing', async (_n, raw, message) => {
    loadReview.mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [{ ...lineRow, buyAs: _n === 'bad input' ? 'measured' : null }],
      openLines: [],
    });
    const r = await sendReview(raw);
    expect(r).toMatchObject({ status: 'error', message: expect.stringMatching(message) });
    expect(sendGroceryLines).not.toHaveBeenCalled();
  });

  it('refuses when a recipe is gone', async () => {
    loadReview.mockResolvedValue({ recipes: [], lines: [], openLines: [] });
    expect(await sendReview(input)).toMatchObject({
      status: 'error',
      message: expect.stringContaining('not found'),
    });
    expect(sendGroceryLines).not.toHaveBeenCalled();
  });

  it('saves the kind picked under "Not sure" to the catalog after the send', async () => {
    loadReview.mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [{ ...lineRow, buyAs: null }],
      openLines: [],
    });
    sendGroceryLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    const raw = { ...input, picks: [{ recipeId: A, position: 0, kind: 'whole' }] };
    expect(await sendReview(raw)).toMatchObject({ status: 'sent', kindNotSaved: false });
    expect(saveCatalogKinds).toHaveBeenCalledWith([
      { canonicalIngredientId: 'onion', kind: 'whole' },
    ]);
  });

  it('still reports the send when the catalog save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loadReview.mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [{ ...lineRow, buyAs: null }],
      openLines: [],
    });
    sendGroceryLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    saveCatalogKinds.mockRejectedValue(new Error('x'));
    const raw = { ...input, picks: [{ recipeId: A, position: 0, kind: 'whole' }] };
    expect(await sendReview(raw)).toMatchObject({ status: 'sent', kindNotSaved: true });
  });
});
