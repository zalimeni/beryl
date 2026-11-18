import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const updates: unknown[] = [];
const rpcs: { fn: string; args: { recipe_ids: string[]; new_status: string } }[] = [];
let failOnCall = 0;

vi.mock('./db', () => ({
  describeDbError: (error: { message: string }) => error.message,
  createRecipesClient: async () => ({
    from: () => ({
      update: (changes: unknown) => {
        updates.push(changes);
        return { eq: () => ({ select: async () => ({ data: [{ id: 'r1' }], error: null }) }) };
      },
    }),
    rpc: async (fn: string, args: { recipe_ids: string[]; new_status: string }) => {
      rpcs.push({ fn, args });
      if (rpcs.length === failOnCall) return { data: null, error: { message: 'db down' } };
      return { data: args.recipe_ids.length, error: null };
    },
  }),
}));

const { setRecipeStatus, setRecipesStatus } = await import('./mutations');

beforeEach(() => {
  updates.length = 0;
  rpcs.length = 0;
  failOnCall = 0;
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

describe('setRecipesStatus batches', () => {
  const idsOf = (count: number) => Array.from({ length: count }, (_, n) => `id${n}`);

  it.each([
    [0, []],
    [1, [1]],
    [200, [200]],
    [201, [200, 1]],
    [450, [200, 200, 50]],
    [1000, [200, 200, 200, 200, 200]],
  ])('%i ids make calls of %j and change them all', async (count, sizes) => {
    expect(await setRecipesStatus(idsOf(count), 'keep')).toEqual({ ok: true, value: count });
    expect(rpcs.map((call) => call.args.recipe_ids.length)).toEqual(sizes);
    expect(rpcs.flatMap((call) => call.args.recipe_ids)).toEqual(idsOf(count));
  });

  it('says how many changed when a later batch fails', async () => {
    failOnCall = 3;
    expect(await setRecipesStatus(idsOf(450), 'keep')).toEqual({
      ok: false,
      message: 'db down 400 of 450 recipes were changed before that.',
    });
    expect(rpcs).toHaveLength(3);
  });

  it('gives the plain message when the first batch fails', async () => {
    failOnCall = 1;
    expect(await setRecipesStatus(idsOf(450), 'keep')).toEqual({ ok: false, message: 'db down' });
  });
});
