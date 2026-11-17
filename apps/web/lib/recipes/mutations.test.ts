import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const updates: unknown[] = [];
const rpcs: { fn: string; args: unknown }[] = [];

vi.mock('./db', () => ({
  describeDbError: (error: { message: string }) => error.message,
  createRecipesClient: async () => ({
    from: () => ({
      update: (changes: unknown) => {
        updates.push(changes);
        return { eq: () => ({ select: async () => ({ data: [{ id: 'r1' }], error: null }) }) };
      },
    }),
    rpc: async (fn: string, args: unknown) => {
      rpcs.push({ fn, args });
      return { data: 2, error: null };
    },
  }),
}));

const { setRecipeStatus, setRecipesStatus } = await import('./mutations');

beforeEach(() => {
  updates.length = 0;
  rpcs.length = 0;
});

describe('status changes are not reviews', () => {
  it.each(['to_try', 'keep', 'retired'] as const)(
    'setRecipeStatus(%s) writes the status column only',
    async (status) => {
      expect(await setRecipeStatus('r1', status)).toEqual({ ok: true, value: undefined });
      expect(updates).toEqual([{ status }]);
    },
  );

  it('setRecipesStatus passes ids and status, and nothing about review', async () => {
    expect(await setRecipesStatus(['a', 'b'], 'keep')).toEqual({ ok: true, value: 2 });
    expect(rpcs).toEqual([
      { fn: 'set_recipes_status', args: { recipe_ids: ['a', 'b'], new_status: 'keep' } },
    ]);
  });
});
