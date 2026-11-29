import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../db', () => ({ createRecipesClient: vi.fn() }));

const { BACKFILL_LIMITS, backfillPictures, parsePerRun } = await import('./backfill');

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);

/** A client whose recipes query answers from a list, honouring order, gt, and limit. */
function client(rows: string[], calls: string[] = []) {
  return {
    from: () => {
      let after: string | null = null;
      let limit = Infinity;
      const chain = {
        select: () => chain,
        is: () => chain,
        ilike: () => chain,
        order: () => chain,
        gt: (_column: string, value: string) => {
          after = value;
          calls.push(`gt:${value}`);
          return chain;
        },
        limit: (n: number) => {
          limit = n;
          return chain;
        },
        then: (resolve: (value: unknown) => void) => {
          const matching = rows.filter((id) => after === null || id > after);
          resolve({
            data: matching.slice(0, limit).map((id) => ({ id })),
            count: matching.length,
            error: null,
          });
        },
      };
      return chain;
    },
  } as never;
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('parsePerRun', () => {
  it.each([
    ['5', 5],
    [10, 10],
    ['20', 20],
    ['1000', BACKFILL_LIMITS.defaultPerRun],
    ['-1', BACKFILL_LIMITS.defaultPerRun],
    ['abc', BACKFILL_LIMITS.defaultPerRun],
    [null, BACKFILL_LIMITS.defaultPerRun],
  ])('%j gives %j', (raw, expected) => {
    expect(parsePerRun(raw)).toBe(expected);
  });
});

describe('backfillPictures', () => {
  it('tries at most the limit, and says where to carry on', async () => {
    const all = ids(12);
    const fetchOne = vi.fn(async () => ({ ok: true as const, path: 'p' }));
    const summary = await backfillPictures(client(all), 5, null, { fetchOne });
    expect(fetchOne).toHaveBeenCalledTimes(5);
    expect(summary).toEqual({ tried: 5, added: 5, remaining: 7, nextAfter: all[4] });
  });

  it('carries on after the cursor and finishes', async () => {
    const all = ids(7);
    const fetchOne = vi.fn(async () => ({
      ok: false as const,
      reason: 'no-picture-on-page' as const,
    }));
    const summary = await backfillPictures(client(all), 5, all[4]!, { fetchOne });
    expect(fetchOne).toHaveBeenCalledTimes(2);
    expect(summary).toEqual({ tried: 2, added: 0, remaining: 0, nextAfter: null });
  });

  it('stops starting recipes after the time budget', async () => {
    const all = ids(5);
    let clock = 0;
    const fetchOne = vi.fn(async () => {
      clock += BACKFILL_LIMITS.budgetMs / 2 + 1;
      return { ok: true as const, path: 'p' };
    });
    const summary = await backfillPictures(client(all), 5, null, { fetchOne, now: () => clock });
    expect(summary?.tried).toBe(2);
    expect(summary?.nextAfter).toBe(all[1]);
  });

  it('asks to add only where there is no picture, and the budget leaves room inside maxDuration', async () => {
    const fetchOne = vi.fn(async () => ({ ok: true as const, path: 'p' }));
    await backfillPictures(client(ids(1)), 5, null, { fetchOne });
    expect(fetchOne).toHaveBeenCalledWith(expect.anything(), ids(1)[0], undefined, {
      onlyIfNone: true,
    });
    // 60 s page limit, 8 s page, 8 s picture, some seconds for sharp and storage.
    expect(BACKFILL_LIMITS.budgetMs + 8000 + 8000 + 10_000).toBeLessThanOrEqual(60_000);
  });

  it('does not say all done when the final count fails', async () => {
    const all = ids(3);
    const real = client(all) as unknown as { from: () => Record<string, unknown> };
    let calls = 0;
    const flaky = {
      from: () => {
        calls += 1;
        const chain = real.from() as { then: (r: (v: unknown) => void) => void };
        if (calls === 2) chain.then = (r) => r({ data: null, count: null, error: { code: 'x' } });
        return chain;
      },
    } as never;
    const fetchOne = vi.fn(async () => ({ ok: true as const, path: 'p' }));
    const summary = await backfillPictures(flaky, 2, null, { fetchOne });
    expect(summary).toEqual({ tried: 2, added: 2, remaining: null, nextAfter: all[1] });
  });

  it('returns null when the list cannot be read', async () => {
    const broken = {
      from: () => {
        const chain: Record<string, unknown> = {};
        for (const name of ['select', 'is', 'ilike', 'order', 'gt', 'limit'])
          chain[name] = () => chain;
        chain.then = (resolve: (value: unknown) => void) =>
          resolve({ data: null, count: null, error: { code: '42501', message: 'x' } });
        return chain;
      },
    } as never;
    expect(await backfillPictures(broken, 5, null)).toBeNull();
  });
});
