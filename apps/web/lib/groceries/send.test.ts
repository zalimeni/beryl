import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const rpc = vi.fn();
vi.mock('./db', () => ({ createGroceriesClient: async () => ({ rpc }) }));

const { describeSendError, sendGroceryLines } = await import('./send');

const line = {
  itemNorm: 'onion',
  title: 'Onion',
  buyAs: 'measured' as const,
  amountText: '3',
  amounts: [{ quantity: 3, unit: null }],
  recipeIds: ['90000000-0000-4000-8000-000000000001'],
};

afterEach(() => {
  rpc.mockReset();
  vi.restoreAllMocks();
});

describe('describeSendError', () => {
  it.each([
    ['42501', /permission/],
    ['23503', /not found/],
    ['22023', /not valid/],
    ['XX000', /Try again/],
    [undefined, /Try again/],
  ])('code %s', (code, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(describeSendError({ code })).toMatch(expected);
  });

  it('logs only the code of an unexpected error', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    describeSendError({ code: 'XX000' });
    expect(log).toHaveBeenCalledWith('send grocery lines failed', { code: 'XX000' });
  });
});

describe('sendGroceryLines', () => {
  it('calls the function with the lines and returns the counts', async () => {
    rpc.mockResolvedValue({ data: { queued: 1, merged: 2, skipped: 3 }, error: null });
    expect(await sendGroceryLines([line])).toEqual({
      ok: true,
      queued: 1,
      merged: 2,
      skipped: 3,
    });
    expect(rpc).toHaveBeenCalledWith('grocery_queue_send', { p_lines: [line] });
  });

  it.each([
    ['42501', /permission/],
    ['23503', /not found/],
    ['22023', /not valid/],
  ])('maps database error %s to a message', async (code, expected) => {
    rpc.mockResolvedValue({ data: null, error: { code, message: 'Line 1: raw text' } });
    const result = await sendGroceryLines([line]);
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(expected) });
    // The raw database text never reaches people.
    expect(JSON.stringify(result)).not.toContain('raw text');
  });

  it.each([[null], [{}], [{ queued: 1 }], [{ queued: 'x', merged: 0, skipped: 0 }]])(
    'refuses an unexpected response %j',
    async (data) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      rpc.mockResolvedValue({ data, error: null });
      expect(await sendGroceryLines([line])).toMatchObject({ ok: false });
    },
  );
});
