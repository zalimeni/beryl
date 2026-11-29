import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

type Tables = Record<string, { data: unknown; error: unknown }>;
let tables: Tables;
let updates: unknown[];
let entry: unknown;
let planned: unknown[];

vi.mock('../supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const result = () => tables[table]!;
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        update: (values: unknown) => {
          updates.push(values);
          return chain;
        },
        maybeSingle: async () => result(),
        then: (resolve: (value: unknown) => unknown) => resolve(result()),
      };
      return chain;
    },
  }),
}));
vi.mock('./queries', () => ({
  getPlanEntry: async () => entry,
  listPlanEntries: async () => planned,
}));
vi.mock('./mutations', () => ({
  addPlanEntry: vi.fn(async () => ({ ok: true, plannedOn: '2026-11-27' })),
  describePlanError: () => 'bad',
}));

const { freezeLeftovers, loadLeftoversPrompt, planLeftovers, promptAfterCooked } =
  await import('./leftovers-prompt');
const { addPlanEntry } = await import('./mutations');

const base = {
  id: 'e1',
  plannedOn: '2026-11-25',
  slot: 'weeknight_meal',
  recipeId: 'r1',
  recipeTitle: 'Test stew',
  mealId: null,
  cookedId: 'c1',
  batch: 1,
};

function setup(over: { frozen?: boolean; planned?: unknown[]; ask?: boolean } = {}) {
  entry = base;
  planned = over.planned ?? [];
  updates = [];
  tables = {
    cooked_meals: {
      data: { cooked_on: '2026-11-25', leftovers_frozen: over.frozen ?? false, id: 'c1' },
      error: null,
    },
    recipes: { data: { servings: 6 }, error: null },
    household_settings: {
      data: { ask_leftovers: over.ask ?? true, adults: 2, children: 1, planning_day: 1 },
      error: null,
    },
  };
}

beforeEach(() => {
  vi.mocked(addPlanEntry).mockClear();
  setup();
});

const leftoversRow = { plannedOn: '2026-11-27', slot: 'leftovers', recipeId: 'r1' };

describe('loadLeftoversPrompt', () => {
  it.each([
    ['not answered', {}, true],
    ['setting off', { ask: false }, false],
    ['already frozen', { frozen: true }, false],
    ['leftovers already planned', { planned: [leftoversRow] }, false],
    ['leftovers of another recipe', { planned: [{ ...leftoversRow, recipeId: 'r2' }] }, true],
  ])('%s', async (_name, over, shown) => {
    setup(over);
    expect((await loadLeftoversPrompt('e1')) !== null).toBe(shown);
  });
});

describe('answers', () => {
  it('plans leftovers when not answered', async () => {
    expect(await planLeftovers('e1', '2026-11-27')).toMatchObject({ ok: true });
    expect(addPlanEntry).toHaveBeenCalledOnce();
  });

  it.each([
    ['frozen', { frozen: true }],
    ['planned', { planned: [leftoversRow] }],
  ])('refuses to plan when already %s', async (_name, over) => {
    setup(over);
    expect(await planLeftovers('e1', '2026-11-28')).toMatchObject({ ok: false });
    expect(addPlanEntry).not.toHaveBeenCalled();
  });

  it('freezes when not answered', async () => {
    expect(await freezeLeftovers('e1')).toMatchObject({ ok: true });
    expect(updates).toEqual([{ leftovers_frozen: true }]);
  });

  it.each([
    ['frozen', { frozen: true }],
    ['planned', { planned: [leftoversRow] }],
  ])('refuses to freeze when already %s', async (_name, over) => {
    setup(over);
    expect(await freezeLeftovers('e1')).toMatchObject({ ok: false });
    expect(updates).toEqual([]);
  });
});

describe('promptAfterCooked', () => {
  it('gives the prompt', async () => {
    expect(await promptAfterCooked('e1')).toMatchObject({ entryId: 'e1' });
  });

  it('logs a read error and skips the prompt', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    tables.household_settings = { data: null, error: { code: 'XX000' } };
    expect(await promptAfterCooked('e1')).toBeNull();
    expect(log).toHaveBeenCalledWith('load leftovers prompt failed', { code: 'XX000' });
    log.mockRestore();
  });
});
