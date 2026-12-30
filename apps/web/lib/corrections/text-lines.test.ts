import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const LINE = '50000000-0000-4000-8000-000000000001';

const rpcs: { fn: string; args: unknown }[] = [];
let rpcError: { code?: string; message: string } | null = null;
let stored: {
  original_text: string;
  needs_review: boolean;
  canonical_ingredient_id: string | null;
  item: string | null;
} | null = null;

vi.mock('../recipes/db', () => ({
  PG_INSUFFICIENT_PRIVILEGE: '42501',
  PG_NO_DATA_FOUND: 'P0002',
  createRecipesClient: async () => ({
    rpc: async (fn: string, args: unknown) => {
      rpcs.push({ fn, args });
      return { error: rpcError };
    },
    from: () => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: stored, error: null }),
      };
      return q;
    },
  }),
}));

beforeEach(() => {
  rpcs.length = 0;
  rpcError = null;
  stored = {
    original_text: 'Make 2X (serves 8)',
    needs_review: true,
    canonical_ingredient_id: null,
    item: null,
  };
});

describe('markNotIngredient', () => {
  it('marks one line through the database function', async () => {
    const { markNotIngredient } = await import('./text-lines');
    expect(await markNotIngredient(LINE)).toEqual({ ok: true, value: undefined });
    expect(rpcs).toMatchObject([
      {
        fn: 'mark_lines_not_ingredient',
        args: {
          line_ids: [LINE],
          only_to_fix: true,
          corrections: [{ parsed: expect.any(Object), parser_version: expect.any(String) }],
        },
      },
    ]);
  });

  it('marks a line that is not in To fix when asked', async () => {
    const { markNotIngredient } = await import('./text-lines');
    await markNotIngredient(LINE, { onlyToFix: false });
    expect(rpcs[0]?.args).toMatchObject({ line_ids: [LINE], only_to_fix: false });
  });

  it('says plainly when the line is not in To fix', async () => {
    rpcError = { code: 'P0002', message: 'line is not in To fix' };
    const { markNotIngredient } = await import('./text-lines');
    expect(await markNotIngredient(LINE)).toMatchObject({ ok: false });
  });
});

describe('makeLineIngredient', () => {
  it('sends the item the parser reads from the stored text', async () => {
    const { makeLineIngredient } = await import('./text-lines');
    expect((await makeLineIngredient(LINE)).ok).toBe(true);
    expect(rpcs[0]?.fn).toBe('make_line_ingredient');
    expect(rpcs[0]?.args).toMatchObject({ line_id: LINE });
  });

  it('refuses a line that is not a text line', async () => {
    stored = null;
    const { makeLineIngredient } = await import('./text-lines');
    expect(await makeLineIngredient(LINE)).toMatchObject({ ok: false });
    expect(rpcs).toEqual([]);
  });
});
