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
const loadSharePayload = vi.fn();
vi.mock('../../../lib/groceries/share', () => ({
  loadSharePayload: (...a: unknown[]) => loadSharePayload(...a),
}));

const clearBasket = vi.fn();
const sendBasketLines = vi.fn();
vi.mock('../../../lib/groceries/basket', () => ({
  clearBasket: (...a: unknown[]) => clearBasket(...a),
  sendBasketLines: (...a: unknown[]) => sendBasketLines(...a),
}));

const loadGroceries = vi.fn();
vi.mock('../../../lib/groceries/queries', () => ({
  loadGroceries: (...a: unknown[]) => loadGroceries(...a),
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
const ROW = '5b2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6d';

beforeEach(() => {
  loadReview.mockReset();
  saveCatalogKinds.mockReset().mockResolvedValue(0);
  sendGroceryLines.mockReset();
  clearBasket.mockReset().mockResolvedValue(undefined);
  sendBasketLines.mockReset();
  loadGroceries.mockReset().mockResolvedValue({ waiting: [], onList: [], bought: [] });
  loadSharePayload.mockReset().mockResolvedValue({ text: '{}', count: 0, rest: 0 });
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
    ['bad input', { recipeIds: [] }, 'measured', /not valid/],
    ['a ticked "Not sure"', input, null, /Pick a kind/],
  ])('refuses %s and sends nothing', async (_n, raw, buyAs, message) => {
    loadReview.mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [{ ...lineRow, buyAs }],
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

  it('returns the share text after the send', async () => {
    loadReview.mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [lineRow],
      openLines: [],
    });
    sendGroceryLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    const share = { text: '{"ids":["a"],"items":[]}', count: 1, rest: 0 };
    loadSharePayload.mockResolvedValue(share);
    const waiting = [{ id: 'a', title: 'Onions' }];
    const onList = [{ id: 'b', title: 'Milk' }];
    loadGroceries.mockResolvedValue({ waiting, onList, bought: [] });
    expect(await sendReview(input)).toMatchObject({
      status: 'sent',
      share,
      sync: { queued: waiting, onList },
    });
  });

  it('still reports the send when the share text cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loadReview.mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [lineRow],
      openLines: [],
    });
    sendGroceryLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    loadSharePayload.mockRejectedValue(new Error('x'));
    expect(await sendReview(input)).toMatchObject({ status: 'sent', share: null, sync: null });
  });
});

describe('sendReview and the basket (#390)', () => {
  beforeEach(() => {
    loadReview.mockReset().mockResolvedValue({
      recipes: [{ id: A, title: 'Chilli' }],
      lines: [lineRow],
      openLines: [],
    });
  });

  it('takes the sent recipes out of the basket', async () => {
    sendGroceryLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    expect(await sendReview(input)).toMatchObject({ status: 'sent' });
    expect(clearBasket).toHaveBeenCalledWith([A]);
  });

  it('keeps the basket when the send fails', async () => {
    sendGroceryLines.mockResolvedValue({ ok: false, message: 'Something went wrong. Try again.' });
    expect(await sendReview(input)).toMatchObject({ status: 'error' });
    expect(clearBasket).not.toHaveBeenCalled();
  });

  it('still reports the send when the basket cannot be emptied', async () => {
    sendGroceryLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    clearBasket.mockRejectedValue(new Error('clear basket', { cause: { code: 'XX000' } }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendReview(input)).toMatchObject({ status: 'sent', queued: 1 });
    expect(spy).toHaveBeenCalledWith('groceries: clear basket failed', { code: 'XX000' });
    spy.mockRestore();
  });

  it('claims the basket rows in the send when the review came from the basket', async () => {
    sendBasketLines.mockResolvedValue({ ok: true, queued: 1, merged: 0, skipped: 0 });
    const res = await sendReview({ ...input, basket: [{ id: ROW, batch: 1 }] });
    expect(res).toMatchObject({ status: 'sent' });
    expect(sendBasketLines.mock.calls[0]?.[1]).toEqual([{ id: ROW, batch: 1 }]);
    expect(sendGroceryLines).not.toHaveBeenCalled();
    expect(clearBasket).not.toHaveBeenCalled();
  });

  it('reports a basket that another phone sent first, and sends nothing else', async () => {
    sendBasketLines.mockResolvedValue({
      ok: false,
      message: 'Sent from another phone. Reload the page.',
    });
    expect(await sendReview({ ...input, basket: [{ id: ROW, batch: 1 }] })).toEqual({
      status: 'error',
      message: 'Sent from another phone. Reload the page.',
    });
  });
});
