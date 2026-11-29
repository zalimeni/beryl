import { DEFAULT_STOCK_CHECK_DAYS } from '@beryl/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const query = {
  select: vi.fn(),
  in: vi.fn(),
  gte: vi.fn(),
  order: vi.fn(),
  maybeSingle: vi.fn(),
};
const from = vi.fn();
vi.mock('./db', () => ({ createGroceriesClient: async () => ({ from }) }));

const { loadReviewStock, stockReadCutoff } = await import('./review-stock');

const NOW = new Date('2026-11-28T12:00:00Z');
const A = '10000000-0000-4000-8000-00000000000a';
const B = '10000000-0000-4000-8000-00000000000b';

let settings: { data: unknown; error: unknown };
let checks: { data: unknown; error: unknown };

beforeEach(() => {
  vi.restoreAllMocks();
  settings = { data: { stock_check_days: 7, timezone: 'Europe/London' }, error: null };
  checks = { data: [], error: null };
  for (const fn of Object.values(query)) fn.mockReset();
  from.mockReset();
  from.mockImplementation((table: string) =>
    table === 'pantry_checks' ? checksQuery() : settingsQuery(),
  );
});

function settingsQuery() {
  query.select.mockReturnValue({ maybeSingle: query.maybeSingle });
  query.maybeSingle.mockResolvedValue(settings);
  return { select: query.select };
}

function checksQuery() {
  const chain = { in: query.in, gte: query.gte, order: query.order };
  query.select.mockReturnValue(chain);
  query.in.mockReturnValue(chain);
  query.gte.mockReturnValue(chain);
  query.order.mockResolvedValue(checks);
  return { select: query.select };
}

describe('stockReadCutoff', () => {
  it.each([
    [7, '2026-11-20T12:00:00.000Z'],
    [1, '2026-11-26T12:00:00.000Z'],
    [90, '2026-08-29T12:00:00.000Z'],
    [0, '2026-11-20T12:00:00.000Z'],
    [Number.NaN, '2026-11-20T12:00:00.000Z'],
  ])('interval %s reads from %s', (days, expected) => {
    expect(stockReadCutoff(days, NOW)).toBe(expected);
  });
});

describe('loadReviewStock', () => {
  it('bounds the read by the interval plus one day', async () => {
    await loadReviewStock([A], NOW);
    expect(query.gte).toHaveBeenCalledWith('checked_at', '2026-11-20T12:00:00.000Z');
  });

  it('uses the household interval for the bound', async () => {
    settings = { data: { stock_check_days: 3, timezone: null }, error: null };
    await loadReviewStock([A], NOW);
    expect(query.gte).toHaveBeenCalledWith('checked_at', '2026-11-24T12:00:00.000Z');
  });

  it('falls back to the default interval with no settings row', async () => {
    settings = { data: null, error: null };
    const out = await loadReviewStock([A], NOW);
    expect(out.intervalDays).toBe(DEFAULT_STOCK_CHECK_DAYS);
    expect(query.gte).toHaveBeenCalledWith('checked_at', '2026-11-20T12:00:00.000Z');
  });

  it('returns one answer per ingredient, the newest', async () => {
    checks = {
      data: [
        { canonical_ingredient_id: A, have: false, checked_at: '2026-11-27T09:00:00Z' },
        { canonical_ingredient_id: A, have: true, checked_at: '2026-11-22T09:00:00Z' },
        { canonical_ingredient_id: B, have: true, checked_at: '2026-11-25T09:00:00Z' },
      ],
      error: null,
    };
    const out = await loadReviewStock([A, B, A], NOW);
    expect(Object.keys(out.checks).sort()).toEqual([A, B]);
    expect(out.checks[A]).toEqual({ have: false, checkedAt: '2026-11-27T09:00:00Z' });
    expect(out.timeZone).toBe('Europe/London');
    expect(query.in).toHaveBeenCalledWith('canonical_ingredient_id', [A, B]);
  });

  it('skips the answers read with no ingredients', async () => {
    const out = await loadReviewStock([], NOW);
    expect(out.checks).toEqual({});
    expect(query.gte).not.toHaveBeenCalled();
  });

  it.each([
    ['settings', () => (settings = { data: null, error: { code: '42501' } })],
    ['answers', () => (checks = { data: null, error: { code: 'XX000' } })],
  ])('logs the code and asks about everything when %s fail', async (_name, fail) => {
    fail();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await loadReviewStock([A], NOW);
    expect(out).toEqual({
      intervalDays: DEFAULT_STOCK_CHECK_DAYS,
      timeZone: null,
      checks: {},
      readFailed: true,
    });
    expect(log).toHaveBeenCalledTimes(1);
  });
});
