import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const updates: unknown[] = [];
const rpcs: { fn: string; args: { recipe_ids: string[]; new_status: string } }[] = [];
let failOnCall = 0;
let failCode: string | undefined;

vi.mock('./db', () => ({
  PG_CHECK_VIOLATION: '23514',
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
      if (rpcs.length === failOnCall)
        return { data: null, error: { message: 'db down', code: failCode } };
      return { data: args.recipe_ids.length, error: null };
    },
  }),
}));

const { setRecipeStatus, setRecipesStatus, setRecipesTag } = await import('./mutations');

beforeEach(() => {
  updates.length = 0;
  rpcs.length = 0;
  failOnCall = 0;
  failCode = undefined;
});

describe('status changes are not reviews', () => {
  it.each(['to_try', 'keep'] as const)(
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

describe('setRecipesTag', () => {
  const full = 'A selected recipe already has 20 tags, the most allowed.';

  it('passes the ids, the tag, and the direction', async () => {
    expect(await setRecipesTag(['a', 'b'], 'bad title', false)).toEqual({ ok: true, value: 2 });
    expect(rpcs).toEqual([
      {
        fn: 'set_recipes_tag',
        args: { recipe_ids: ['a', 'b'], tag: 'bad title', present: false },
      },
    ]);
  });

  it.each([
    [1, full],
    [2, `${full} 200 of 201 recipes were changed before that.`],
  ])('explains a full recipe in batch %i', async (call, message) => {
    failOnCall = call;
    failCode = '23514';
    const ids = Array.from({ length: 201 }, (_, n) => `id${n}`);
    expect(await setRecipesTag(ids, 'x', true)).toEqual({ ok: false, message });
  });
});
