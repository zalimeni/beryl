import { STOCK_ESTIMATE_DAYS } from '@beryl/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

type Result = { data: unknown; error: unknown };
let tables: Record<string, Result>;
const calls: { table: string; method: string; args: unknown[] }[] = [];

/** A chain that records each call and resolves to the table's result. */
function chain(table: string): unknown {
  const handler: ProxyHandler<object> = {
    get(_t, prop: string) {
      if (prop === 'then') {
        return (resolve: (r: Result) => unknown) => resolve(tables[table] as Result);
      }
      return (...args: unknown[]) => {
        calls.push({ table, method: prop, args });
        return proxy;
      };
    },
  };
  const proxy: unknown = new Proxy({}, handler);
  return proxy;
}
const from = (table: string) => chain(table);
vi.mock('./db', () => ({ createGroceriesClient: async () => ({ from }) }));

const { loadReviewStock, stockReadCutoff } = await import('./review-stock');

const NOW = new Date('2026-11-28T12:00:00Z');
const A = '10000000-0000-4000-8000-00000000000a';

beforeEach(() => {
  vi.restoreAllMocks();
  calls.length = 0;
  tables = {
    household_settings: {
      data: { stock_check_days: 7, stock_mode: 'smart', timezone: 'Europe/London' },
      error: null,
    },
    canonical_ingredients: {
      data: [{ id: A, name: 'cumin', buy_as: 'pantry', stock_lasts: 'slow' }],
      error: null,
    },
    pantry_checks: {
      data: [{ canonical_ingredient_id: A, level: 'some', checked_at: '2026-11-25T09:00:00Z' }],
      error: null,
    },
    cooked_meals: {
      data: [
        { created_at: '2026-11-26T18:00:00Z', recipe_id: 'r1', plan_entries: { batch: 2 } },
        { created_at: '2026-11-27T18:00:00Z', recipe_id: 'r1', plan_entries: null },
      ],
      error: null,
    },
    recipe_ingredients: {
      data: [
        {
          recipe_id: 'r1',
          canonical_ingredient_id: A,
          quantity: null,
          quantity_max: null,
          unit: null,
          buy_as: null,
        },
      ],
      error: null,
    },
  };
});

describe('stockReadCutoff', () => {
  it('reads back the estimate window', () => {
    expect(stockReadCutoff(NOW)).toBe(
      new Date(NOW.getTime() - STOCK_ESTIMATE_DAYS * 86_400_000).toISOString(),
    );
  });
});

describe('loadReviewStock', () => {
  it('reads the mode, the lasts, the newest answer, and the uses since (batch 1 when not planned)', async () => {
    const out = await loadReviewStock([A, A], NOW);
    expect(out).toMatchObject({
      mode: 'smart',
      intervalDays: 7,
      timeZone: 'Europe/London',
      lasts: { [A]: 'slow' },
      uses: { [A]: [2, 1] },
    });
    expect(out.checks[A]).toEqual({ level: 'some', checkedAt: '2026-11-25T09:00:00Z' });
  });

  it('bounds the answers read', async () => {
    await loadReviewStock([A], NOW);
    const gte = calls.find((c) => c.table === 'pantry_checks' && c.method === 'gte');
    expect(gte?.args).toEqual(['checked_at', stockReadCutoff(NOW)]);
  });

  it('skips the reads with no ingredients', async () => {
    const out = await loadReviewStock([], NOW);
    expect(out.checks).toEqual({});
    expect(calls.some((c) => c.table === 'pantry_checks')).toBe(false);
  });

  it('does not read the cooked log in never mode', async () => {
    (tables.household_settings as Result).data = {
      stock_check_days: 7,
      stock_mode: 'never',
      timezone: null,
    };
    const out = await loadReviewStock([A], NOW);
    expect(out.mode).toBe('never');
    expect(out.uses).toEqual({});
    expect(calls.some((c) => c.table === 'cooked_meals')).toBe(false);
  });

  it('falls back to smart and 7 days with no settings row', async () => {
    (tables.household_settings as Result).data = null;
    const out = await loadReviewStock([A], NOW);
    expect(out.mode).toBe('smart');
    expect(out.intervalDays).toBe(7);
  });

  it.each([
    ['settings', 'household_settings'],
    ['the catalog', 'canonical_ingredients'],
    ['answers', 'pantry_checks'],
    ['the cooked log', 'cooked_meals'],
    ['the recipe lines', 'recipe_ingredients'],
  ])('logs the code and asks about everything when %s fail', async (_name, table) => {
    (tables[table] as Result).data = null;
    (tables[table] as Result).error = { code: 'XX000' };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await loadReviewStock([A], NOW);
    expect(out).toMatchObject({ checks: {}, uses: {}, readFailed: true });
    expect(log).toHaveBeenCalled();
  });
});
