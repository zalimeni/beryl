import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
const requireRole = vi.fn();
vi.mock('../../../../lib/auth/session', () => ({
  requireRole: (...a: unknown[]) => requireRole(...a),
}));
const recordStockAnswer = vi.fn();
const recordStockLasts = vi.fn();
vi.mock('../../../../lib/groceries/review-stock', () => ({
  recordStockAnswer: (...a: unknown[]) => recordStockAnswer(...a),
  recordStockLasts: (...a: unknown[]) => recordStockLasts(...a),
}));

const { saveStockLevel, saveStockLasts } = await import('./actions');

const ID = '20000000-0000-4000-8000-000000000001';

beforeEach(() => {
  vi.restoreAllMocks();
  for (const m of [requireRole, recordStockAnswer, recordStockLasts, revalidatePath]) m.mockReset();
  recordStockAnswer.mockResolvedValue(undefined);
  recordStockLasts.mockResolvedValue(undefined);
});

describe('saveStockLevel', () => {
  it('saves a level and refreshes the Pantry page', async () => {
    expect(await saveStockLevel({ canonicalIngredientId: ID, level: 'low' })).toEqual({
      status: 'ok',
    });
    expect(recordStockAnswer).toHaveBeenCalledWith(ID, 'low');
    expect(revalidatePath).toHaveBeenCalledWith('/groceries/pantry');
  });

  it('refuses a bad level without writing', async () => {
    const res = await saveStockLevel({ canonicalIngredientId: ID, level: 'lots' });
    expect(res.status).toBe('error');
    expect(recordStockAnswer).not.toHaveBeenCalled();
  });

  it.each([
    ['a refused write', '42501', 'You do not have permission to do that.'],
    ['another error', 'XX000', 'The answer was not saved. Try again.'],
  ])('says %s plainly', async (_n, code, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    recordStockAnswer.mockRejectedValue(new Error('x', { cause: { code } }));
    expect(await saveStockLevel({ canonicalIngredientId: ID, level: 'out' })).toEqual({
      status: 'error',
      message,
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('saveStockLasts', () => {
  it('saves how fast an item is used', async () => {
    expect(await saveStockLasts({ canonicalIngredientId: ID, lasts: 'slow' })).toEqual({
      status: 'ok',
    });
    expect(recordStockLasts).toHaveBeenCalledWith(ID, 'slow');
  });

  it('refuses a bad value and reports a failed save', async () => {
    expect((await saveStockLasts({ canonicalIngredientId: ID, lasts: 'quick' })).status).toBe(
      'error',
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    recordStockLasts.mockRejectedValue(new Error('x', { cause: { code: '42501' } }));
    expect(await saveStockLasts({ canonicalIngredientId: ID, lasts: 'fast' })).toMatchObject({
      status: 'error',
    });
  });
});
