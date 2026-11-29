import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
vi.mock('../../../lib/auth/session', () => ({
  requireRole: async () => ({ userId: 'u1', role: 'editor' }),
}));
const loadBasket = vi.fn();
const addEntries = vi.fn();
const sendBasketLines = vi.fn();
const removeEntry = vi.fn();
vi.mock('../../../lib/groceries/basket', () => ({
  loadBasket: (...a: unknown[]) => loadBasket(...a),
  addToBasket: (...a: unknown[]) => addEntries(...a),
  sendBasketLines: (...a: unknown[]) => sendBasketLines(...a),
  removeFromBasket: (...a: unknown[]) => removeEntry(...a),
}));
const loadReview = vi.fn();
vi.mock('../../../lib/groceries/review', () => ({
  loadReview: (...a: unknown[]) => loadReview(...a),
}));
const loadReviewStock = vi.fn();
vi.mock('../../../lib/groceries/review-stock', () => ({
  loadReviewStock: (...a: unknown[]) => loadReviewStock(...a),
}));
const loadSharePayload = vi.fn();
vi.mock('../../../lib/groceries/share', () => ({
  loadSharePayload: (...a: unknown[]) => loadSharePayload(...a),
}));

const { addToBasket, sendBasketNow, takeOutOfBasket } = await import('./basket-actions');

const A = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const ROW = '5b2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6d';
const B = '4a2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6c';

const row = (over: Record<string, unknown>) => ({
  recipeId: A,
  recipeTitle: 'Chilli',
  position: 0,
  canonicalIngredientId: null,
  ingredientName: null,
  item: 'onion',
  originalText: '2 onions',
  quantity: 2,
  quantityMax: null,
  unit: null,
  buyAs: 'measured',
  lineBuyAs: null,
  reviewReason: null,
  flagged: false,
  ...over,
});

const milk = row({
  position: 1,
  item: 'milk',
  originalText: 'milk',
  quantity: null,
  canonicalIngredientId: 'milk',
  ingredientName: 'milk',
  buyAs: 'whole',
});
const cumin = row({
  position: 2,
  item: 'cumin',
  originalText: '1 tsp cumin',
  quantity: 1,
  unit: 'tsp',
  canonicalIngredientId: 'cumin',
  ingredientName: 'cumin',
  buyAs: 'pantry',
});
const sumac = row({
  position: 3,
  item: 'sumac',
  originalText: 'sumac',
  quantity: null,
  buyAs: null,
});

const review = (lines: unknown[], openLines: unknown[] = []) => ({
  recipes: [{ id: A, title: 'Chilli' }],
  lines,
  openLines,
});

/** What loadReviewStock gives, with the parts a test changes. */
function stock(over: Record<string, unknown>) {
  return {
    mode: 'smart',
    intervalDays: 7,
    timeZone: null,
    checks: {},
    lasts: {},
    uses: {},
    catalog: {},
    ...over,
  };
}

beforeEach(() => {
  for (const m of [loadBasket, addEntries, removeEntry, loadReview, sendBasketLines]) {
    m.mockReset();
  }
  revalidatePath.mockReset();
  loadBasket.mockResolvedValue([{ id: ROW, recipeId: A, batch: 1 }]);
  removeEntry.mockResolvedValue(undefined);
  addEntries.mockResolvedValue({ ok: true, total: 1 });
  loadReviewStock.mockReset().mockResolvedValue(stock({}));
  loadSharePayload.mockReset().mockResolvedValue({ text: '{}', count: 3, rest: 0 });
  sendBasketLines.mockResolvedValue({ ok: true, queued: 3, merged: 0, skipped: 0 });
});

describe('addToBasket', () => {
  it('adds, and says how many items and from which recipe', async () => {
    loadReview.mockResolvedValue(review([row({}), milk, cumin]));
    const res = await addToBasket([{ recipeId: A, batch: 1 }]);
    // Pantry is unticked, so two items.
    expect(res).toEqual({ status: 'added', text: 'Added 2 items from Chilli', basketCount: 1 });
    expect(addEntries).toHaveBeenCalledWith([{ recipeId: A, batch: 1 }]);
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
  });

  it('counts a kept "Need it" for a pantry item', async () => {
    loadReview.mockResolvedValue(review([row({}), cumin]));
    loadReviewStock.mockResolvedValue(
      stock({ checks: { cumin: { level: 'out', checkedAt: new Date().toISOString() } } }),
    );
    expect(await addToBasket([{ recipeId: A, batch: 1 }])).toMatchObject({
      text: 'Added 2 items from Chilli',
    });
  });

  it('still confirms when the items cannot be counted', async () => {
    loadReview.mockRejectedValue(new Error('load review'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await addToBasket([{ recipeId: A, batch: 1 }])).toEqual({
      status: 'added',
      text: 'Added to the basket',
      basketCount: 1,
    });
    spy.mockRestore();
  });

  it.each([
    ['bad input', [{ recipeId: 'x', batch: 1 }], { ok: true, total: 1 }, /could not be added/],
    ['a full basket', [{ recipeId: A, batch: 1 }], { ok: false, reason: 'full' }, /basket is full/],
    [
      'a deleted recipe',
      [{ recipeId: A, batch: 1 }],
      { ok: false, reason: 'not-found' },
      /not found/,
    ],
  ])('refuses %s', async (_n, raw, added, message) => {
    addEntries.mockResolvedValue(added);
    const res = await addToBasket(raw);
    expect(res).toMatchObject({ status: 'error', message: expect.stringMatching(message) });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('reports a database error plainly, without the code', async () => {
    addEntries.mockRejectedValue(new Error('add to basket', { cause: { code: '42501' } }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await addToBasket([{ recipeId: A, batch: 1 }])).toEqual({
      status: 'error',
      message: 'Something went wrong. Try again.',
    });
    expect(spy).toHaveBeenCalledWith('groceries: add to basket failed', { code: '42501' });
    spy.mockRestore();
  });
});

describe('sendBasketNow', () => {
  it('sends the review defaults: pantry left out, then empties the basket', async () => {
    loadReview.mockResolvedValue(review([row({}), milk, cumin]));
    const res = await sendBasketNow();
    expect(res).toMatchObject({
      status: 'sent',
      queued: 3,
      byName: 0,
      share: { count: 3 },
    });
    const sent = sendBasketLines.mock.calls[0]?.[0] as { title: string }[];
    expect(sent.map((e) => e.title)).toEqual(['onion', 'Milk']);
    expect(sendBasketLines.mock.calls[0]?.[1]).toEqual([{ id: ROW, batch: 1 }]);
  });

  it('sends a kept "Need it" pantry item', async () => {
    loadReview.mockResolvedValue(review([cumin]));
    loadReviewStock.mockResolvedValue(
      stock({ checks: { cumin: { level: 'out', checkedAt: new Date().toISOString() } } }),
    );
    await sendBasketNow();
    const sent = sendBasketLines.mock.calls[0]?.[0] as { title: string; amountText: unknown }[];
    expect(sent.map((e) => [e.title, e.amountText])).toEqual([['Cumin', null]]);
  });

  it('sends a pantry item that three cooks have used up to low', async () => {
    loadReview.mockResolvedValue(review([cumin]));
    loadReviewStock.mockResolvedValue(
      stock({
        checks: { cumin: { level: 'some', checkedAt: new Date().toISOString() } },
        uses: { cumin: [1, 1, 1] },
      }),
    );
    await sendBasketNow();
    const sent = sendBasketLines.mock.calls[0]?.[0] as { title: string }[];
    expect(sent.map((e) => e.title)).toEqual(['Cumin']);
  });

  it('does not send a pantry item two cooks have used', async () => {
    loadReview.mockResolvedValue(review([row({}), cumin]));
    loadReviewStock.mockResolvedValue(
      stock({
        checks: { cumin: { level: 'some', checkedAt: new Date().toISOString() } },
        uses: { cumin: [1, 1] },
      }),
    );
    await sendBasketNow();
    const sent = sendBasketLines.mock.calls[0]?.[0] as { title: string }[];
    expect(sent.map((e) => e.title)).toEqual(['onion']);
  });

  it('ignores the estimate when the household never asks', async () => {
    loadReview.mockResolvedValue(review([row({}), cumin]));
    loadReviewStock.mockResolvedValue(
      stock({
        mode: 'never',
        checks: { cumin: { level: 'out', checkedAt: new Date().toISOString() } },
        uses: { cumin: [1, 1, 1, 1] },
      }),
    );
    await sendBasketNow();
    const sent = sendBasketLines.mock.calls[0]?.[0] as { title: string }[];
    expect(sent.map((e) => e.title)).toEqual(['onion']);
  });

  it('sends an item with no kind by name only, and says so', async () => {
    loadReview.mockResolvedValue(review([sumac, milk]));
    const res = await sendBasketNow();
    expect(res).toMatchObject({ status: 'sent', byName: 1 });
    const sent = sendBasketLines.mock.calls[0]?.[0] as Record<string, unknown>[];
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      title: 'sumac',
      buyAs: 'whole',
      amountText: null,
      amounts: [],
    });
  });

  it('merges each batch before it combines, and sends held lines as written', async () => {
    const held = row({
      position: 4,
      item: 'asparagus',
      originalText: 'bunch of asparagus',
      quantity: 1,
      unit: 'bunch',
      flagged: true,
      buyAs: 'measured',
    });
    loadBasket.mockResolvedValue([{ id: ROW, recipeId: A, batch: 2 }]);
    loadReview.mockResolvedValue(review([row({}), held]));
    await sendBasketNow();
    const sent = sendBasketLines.mock.calls[0]?.[0] as {
      title: string;
      amountText: string | null;
    }[];
    expect(sent.find((e) => e.title === 'onion')?.amountText).toBe('4');
    expect(sent.some((e) => e.title.includes('x2'))).toBe(true);
  });

  it('keeps the basket and reports the refusal when another phone sent it first', async () => {
    loadReview.mockResolvedValue(review([row({})]));
    sendBasketLines.mockResolvedValue({
      ok: false,
      message: 'Sent from another phone. Reload the page.',
    });
    expect(await sendBasketNow()).toEqual({
      status: 'error',
      message: 'Sent from another phone. Reload the page.',
    });
  });

  it('refuses when the stock answers could not be read', async () => {
    loadReview.mockResolvedValue(review([row({}), cumin]));
    loadReviewStock.mockResolvedValue(stock({ readFailed: true }));
    expect(await sendBasketNow()).toMatchObject({
      status: 'error',
      message: expect.stringMatching(/stock answers/),
    });
    expect(sendBasketLines).not.toHaveBeenCalled();
  });

  it('passes one time to the stock read', async () => {
    loadReview.mockResolvedValue(review([row({})]));
    await sendBasketNow();
    expect(loadReviewStock.mock.calls[0]?.[1]).toBeInstanceOf(Date);
  });

  it.each([
    ['an empty basket', () => loadBasket.mockResolvedValue([]), /basket is empty/],
    [
      'a recipe that is gone',
      () => loadReview.mockResolvedValue({ recipes: [], lines: [], openLines: [] }),
      /not found/,
    ],
    [
      'nothing ticked by default',
      () => loadReview.mockResolvedValue(review([cumin])),
      /Nothing to send by default/,
    ],
  ])('refuses %s and sends nothing', async (_n, arrange, message) => {
    loadReview.mockResolvedValue(review([row({})]));
    arrange();
    expect(await sendBasketNow()).toMatchObject({
      status: 'error',
      message: expect.stringMatching(message),
    });
    expect(sendBasketLines).not.toHaveBeenCalled();
  });

  it('refuses a second send while one runs', async () => {
    let release: () => void = () => {};
    loadReview.mockImplementation(() => new Promise((r) => (release = () => r(review([row({})])))));
    const first = sendBasketNow();
    await vi.waitFor(() => expect(loadReview).toHaveBeenCalledTimes(1));
    expect(await sendBasketNow()).toMatchObject({
      status: 'error',
      message: expect.stringContaining('already running'),
    });
    release();
    expect(await first).toMatchObject({ status: 'sent' });
  });
});

describe('takeOutOfBasket', () => {
  it('removes the recipe', async () => {
    expect(await takeOutOfBasket(B)).toEqual({ status: 'ok' });
    expect(removeEntry).toHaveBeenCalledWith(B);
  });

  it('refuses a bad id', async () => {
    expect(await takeOutOfBasket('x')).toMatchObject({ status: 'error' });
    expect(removeEntry).not.toHaveBeenCalled();
  });
});
