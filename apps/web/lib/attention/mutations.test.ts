import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

type Rpc = { fn: string; args: Record<string, unknown> };
const rpcs: Rpc[] = [];
// The line as stored: its item differs from what a fresh parse reads.
const storedLine = {
  original_text: '2 tbsp olive oil',
  needs_review: true,
  canonical_ingredient_id: null,
  item: 'old wording',
};

vi.mock('../recipes/db', () => ({
  PG_INSUFFICIENT_PRIVILEGE: '42501',
  PG_NO_DATA_FOUND: 'P0002',
  createRecipesClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      return {
        data: {
          alias: 'added',
          also_matched: 3,
          ingredient_id: 'i1',
          name: 'olive oil',
          created: false,
        },
        error: null,
      };
    },
  }),
}));

vi.mock('../corrections/record', () => ({
  loadLine: async () => ({ ok: true, line: storedLine }),
  recordCorrection: async () => null,
}));

const { matchLine, createIngredientForLine } = await import('./mutations');

beforeEach(() => {
  rpcs.length = 0;
});

describe('a match uses the stored wording, not a fresh parse', () => {
  it('matchLine sends the stored item and records it', async () => {
    const result = await matchLine('l1', { id: 'i1', name: 'olive oil' }, true);
    expect(result).toMatchObject({ ok: true, value: { alias: 'old wording', alsoMatched: 3 } });
    expect(rpcs[0]?.args).toMatchObject({
      add_alias: 'old wording',
      correction: { parsed: { item: 'old wording' } },
    });
  });

  it('createIngredientForLine sends the stored item and records it', async () => {
    const input = { name: 'olive oil', foodGroup: 'fats', shelfLife: 'pantry' } as never;
    await createIngredientForLine('l1', input, true);
    expect(rpcs[0]?.args).toMatchObject({
      add_alias: 'old wording',
      correction: { parsed: { item: 'old wording' } },
    });
  });

  it('sends no wording when remembering is off', async () => {
    await matchLine('l1', { id: 'i1', name: 'olive oil' }, false);
    expect(rpcs[0]?.args.add_alias).toBeNull();
  });
});
