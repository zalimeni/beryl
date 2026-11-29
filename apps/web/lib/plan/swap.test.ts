import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

type Call = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
const calls: Call[] = [];
// Fail the nth (from 1) call of "<op>:<first filter column>", e.g. 'update:meal_id#2'.
const failOn = new Set<string>();
const seen = new Map<string, number>();
const getPlanEntry = vi.fn();
const listPlanEntries = vi.fn();

const recipes = [
  { id: 'old', title: 'Chilli', servings: 4 },
  { id: 'new', title: 'Stew', servings: 8 },
];

function builder(table: string) {
  const call: Call = { table, op: 'select', filters: [] };
  const done = (): Promise<unknown> => {
    calls.push(call);
    if (table === 'recipes') return Promise.resolve({ data: recipes, error: null });
    const key = `${call.op}:${call.filters[0]?.[0] ?? ''}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (failOn.has(`${key}#${n}`)) return Promise.resolve({ data: null, error: { code: 'XX000' } });
    return Promise.resolve({ data: [{ planned_on: '2026-11-23' }], error: null });
  };
  const chain: Record<string, unknown> = {
    update: (payload: unknown) => ((call.op = 'update'), (call.payload = payload), chain),
    delete: () => ((call.op = 'delete'), chain),
    select: () => chain,
    eq: (column: string, value: unknown) => (call.filters.push([column, value]), chain),
    in: (column: string, value: unknown) => (call.filters.push([column, value]), chain),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      done().then(resolve, reject),
  };
  return chain;
}

vi.mock('../supabase/server', () => ({ createClient: async () => ({ from: builder }) }));
vi.mock('./queries', () => ({
  getPlanEntry,
  listPlanEntries,
  loadPlanWeek: async () => ({
    days: [
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
    ],
  }),
}));

const { swapPlanEntry } = await import('./swap');

const entry = (over = {}) => ({
  id: 'e1',
  plannedOn: '2026-11-23',
  slot: 'weeknight_meal',
  recipeId: 'old',
  recipeTitle: 'Chilli',
  note: null,
  courses: [],
  mealId: null,
  cookedId: null,
  batch: 2,
  ...over,
});
const leftovers = (id: string, plannedOn: string) =>
  entry({ id, plannedOn, slot: 'leftovers', batch: 1 });
const input = {
  entryId: 'e1',
  recipeId: 'new',
  leftoversStep: false,
  keepLeftovers: false,
  shownLeftovers: [] as string[],
};
const step = { ...input, leftoversStep: true, shownLeftovers: ['l1'] };
const writes = () => calls.filter((c) => c.op !== 'select');

beforeEach(() => {
  calls.length = 0;
  failOn.clear();
  seen.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getPlanEntry.mockResolvedValue(entry());
  listPlanEntries.mockResolvedValue([entry()]);
});

describe('swapPlanEntry with no leftovers', () => {
  it('swaps and gives the new recipe the best-guess batch', async () => {
    const result = await swapPlanEntry(input);
    expect(result).toEqual({ ok: true, plannedOn: '2026-11-23' });
    // ×2 of 4 servings, into 8 servings: ×1. The meal's extras follow.
    expect(writes().map((c) => [c.table, c.op, c.payload, c.filters])).toEqual([
      ['plan_entries', 'update', { recipe_id: 'new', batch: 1 }, [['id', 'e1']]],
      ['plan_entries', 'update', { batch: 1 }, [['meal_id', 'e1']]],
    ]);
  });

  it('keeps the batch when a servings count is missing', async () => {
    recipes[1]!.servings = null as never;
    try {
      await swapPlanEntry(input);
    } finally {
      recipes[1]!.servings = 8;
    }
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.payload).toEqual({ recipe_id: 'new', batch: 2 });
  });

  it('leaves the batch of a meal that has none', async () => {
    getPlanEntry.mockResolvedValue(entry({ slot: 'frozen', batch: 1 }));
    await swapPlanEntry(input);
    expect(writes().map((c) => c.payload)).toEqual([{ recipe_id: 'new' }]);
  });

  it('refuses a swap to the same recipe', async () => {
    const result = await swapPlanEntry({ ...input, recipeId: 'old' });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/already uses/) });
    expect(writes()).toHaveLength(0);
  });

  it('gives a plain batch error for a batch that is not a chip', async () => {
    const result = await swapPlanEntry({ ...input, batch: 7 });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/Choose a batch/) });
  });

  it('says so when the meal is gone', async () => {
    getPlanEntry.mockResolvedValue(null);
    expect(await swapPlanEntry(input)).toMatchObject({ ok: false });
    expect(writes()).toHaveLength(0);
  });
});

describe('swapPlanEntry with leftovers on a later day', () => {
  beforeEach(() => {
    listPlanEntries.mockResolvedValue([entry(), leftovers('l1', '2026-11-25')]);
  });

  it('sends the person to the step when it was skipped', async () => {
    const result = await swapPlanEntry(input);
    expect(result).toMatchObject({
      ok: false,
      message: 'The leftovers have changed. Look again, then swap.',
      review: { plannedOn: '2026-11-23' },
    });
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['one appeared since the step', ['l1']],
    ['one went since the step', ['l1', 'l9']],
    ['a different one was shown', ['l9']],
  ])('sends the person back when %s', async (_name, shownLeftovers) => {
    listPlanEntries.mockResolvedValue(
      _name.startsWith('one appeared')
        ? [entry(), leftovers('l1', '2026-11-25'), leftovers('l2', '2026-11-26')]
        : [entry(), leftovers('l1', '2026-11-25')],
    );
    const result = await swapPlanEntry({ ...step, shownLeftovers });
    expect(result).toMatchObject({ ok: false, review: { plannedOn: '2026-11-23' } });
    expect(writes()).toHaveLength(0);
  });

  it('finds a leftovers entry in the next week', async () => {
    listPlanEntries.mockResolvedValue([entry(), leftovers('l1', '2026-12-01')]);
    const result = await swapPlanEntry({ ...step, keepLeftovers: true });
    expect(result.ok).toBe(true);
    // The window ends a week after the plan week.
    expect(listPlanEntries).toHaveBeenCalledWith('2026-11-23', '2026-12-06');
    expect(writes().at(-1)!.filters).toEqual([['id', ['l1']]]);
  });

  it('leaves a cooked leftovers entry alone', async () => {
    listPlanEntries.mockResolvedValue([
      entry(),
      { ...leftovers('l1', '2026-11-25'), cookedId: 'c1' },
    ]);
    const result = await swapPlanEntry(input);
    expect(result.ok).toBe(true);
  });

  it('says when the extras cannot be put back', async () => {
    failOn.add('delete:id#1');
    failOn.add('update:meal_id#2');
    const result = await swapPlanEntry({ ...step, keepLeftovers: false });
    expect(result).toMatchObject({
      ok: false,
      message: expect.stringMatching(/fix it by hand/),
    });
  });

  it('keeps: the leftovers follow the new recipe', async () => {
    const result = await swapPlanEntry({ ...step, keepLeftovers: true });
    expect(result.ok).toBe(true);
    expect(writes().map((c) => [c.op, c.payload, c.filters])).toEqual([
      ['update', { recipe_id: 'new', batch: 1 }, [['id', 'e1']]],
      ['update', { batch: 1 }, [['meal_id', 'e1']]],
      ['update', { recipe_id: 'new' }, [['id', ['l1']]]],
    ]);
  });

  it('unticked: the leftovers are removed', async () => {
    const result = await swapPlanEntry({ ...step, keepLeftovers: false });
    expect(result.ok).toBe(true);
    const last = writes().at(-1)!;
    expect([last.op, last.filters]).toEqual(['delete', [['id', ['l1']]]]);
  });

  it('uses the batch chosen in the step', async () => {
    await swapPlanEntry({ ...step, keepLeftovers: true, batch: 3 });
    expect(writes()[0]!.payload).toEqual({ recipe_id: 'new', batch: 3 });
  });

  it('puts the meal back when the leftovers fail', async () => {
    failOn.add('delete:id#1');
    const result = await swapPlanEntry({ ...step, keepLeftovers: false });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/not saved/) });
    const undo = writes().filter((c) => c.op === 'update');
    expect(undo.at(-2)!.payload).toEqual({ recipe_id: 'old', batch: 2 });
    expect(undo.at(-1)!.payload).toEqual({ batch: 2 });
  });
});
