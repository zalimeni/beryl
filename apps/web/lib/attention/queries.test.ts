import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

type Call = [method: string, ...args: unknown[]];

/** Every query made, as its table and the builder calls in order. */
let queries: { table: string; calls: Call[] }[] = [];
/** What each query returns, in order. */
let responses: { data: unknown; error: unknown }[] = [];

/** A stand-in for the query builder: records each call, answers at the end. */
function builder(calls: Call[]) {
  const answer = () => Promise.resolve(responses.shift() ?? { data: [], error: null });
  const target: Record<string, (...args: unknown[]) => unknown> = {};
  const proxy: unknown = new Proxy(target, {
    get(_, method: string) {
      return (...args: unknown[]) => {
        calls.push([method, ...args]);
        return method === 'overrideTypes' || method === 'maybeSingle' ? answer() : proxy;
      };
    },
  });
  return proxy;
}

vi.mock('../recipes/db', () => ({
  createRecipesClient: async () => ({
    from(table: string) {
      const calls: Call[] = [];
      queries.push({ table, calls });
      return builder(calls);
    },
  }),
}));
vi.mock('../preferences/client', () => ({ createPreferencesClient: async () => ({}) }));

const queriesModule = await import('./queries');
const { listFlaggedRecipes, listUnmatchedWordings } = queriesModule;

beforeEach(() => {
  queries = [];
  responses = [];
});

const methods = (calls: Call[]) => calls.map(([method]) => method);

describe('listFlaggedRecipes', () => {
  it('reads lines to fix, not every flagged line, so new wordings stay out', async () => {
    await listFlaggedRecipes(10, null);
    expect(queries).toHaveLength(1);
    const [query] = queries;
    expect(query!.table).toBe('recipes');
    const select = String(query!.calls.find(([method]) => method === 'select')?.[1]);
    expect(select).toMatch(/lines_to_fix!inner\(/);
    expect(select).not.toMatch(/recipe_ingredients/);
    expect(query!.calls).toContainEqual(['order', 'position', { referencedTable: 'lines_to_fix' }]);
    expect(query!.calls).toContainEqual(['limit', 11]);
  });

  it('reads a pinned recipe the same way, then leaves it out of the rest', async () => {
    const pinned = { id: 'r1', title: 'Pinned', lines_to_fix: [] };
    responses = [{ data: pinned, error: null }];
    const result = await listFlaggedRecipes(10, 'r1');
    expect(queries.map((q) => q.table)).toEqual(['recipes', 'recipes']);
    expect(queries[0]!.calls).toContainEqual(['eq', 'id', 'r1']);
    expect(queries[0]!.calls).toContainEqual([
      'order',
      'position',
      { referencedTable: 'lines_to_fix' },
    ]);
    expect(queries[1]!.calls).toContainEqual(['neq', 'id', 'r1']);
    expect(result.recipes[0]).toEqual({ id: 'r1', title: 'Pinned', lines: [] });
  });

  it('maps the embedded lines and their ingredient name', async () => {
    const line = {
      id: 'l1',
      position: 0,
      original_text: 'tomatos or onions',
      quantity: null,
      quantity_max: null,
      unit: null,
      note: null,
      canonical_ingredient_id: null,
    };
    responses = [
      {
        data: [{ id: 'r1', title: 'A', lines_to_fix: [{ ...line, canonical_ingredients: null }] }],
        error: null,
      },
    ];
    const result = await listFlaggedRecipes(10, null);
    expect(result).toEqual({
      recipes: [{ id: 'r1', title: 'A', lines: [{ ...line, canonical_name: null }] }],
      hasMore: false,
    });
  });
});

describe('listUnmatchedWordings', () => {
  const row = (item: string, lines: number) => ({
    item,
    lines,
    recipes: 1,
    line_id: `id-${item}`,
  });

  it('reads the view, the most used wording first', async () => {
    await listUnmatchedWordings(50);
    expect(queries).toHaveLength(1);
    expect(queries[0]!.table).toBe('unmatched_wordings');
    expect(queries[0]!.calls).toEqual([
      ['select', 'item, lines, recipes, line_id'],
      ['order', 'lines', { ascending: false }],
      ['order', 'item'],
      ['limit', 51],
      ['overrideTypes'],
    ]);
  });

  it.each([
    [2, [row('sumac', 3), row('zaatar', 1)], ['sumac', 'zaatar'], false],
    [2, [row('sumac', 3), row('zaatar', 1), row('nigella', 1)], ['sumac', 'zaatar'], true],
    [2, [], [], false],
  ])(
    'with a limit of %i, keeps the first rows and says whether more remain',
    async (limit, data, items, hasMore) => {
      responses = [{ data, error: null }];
      const result = await listUnmatchedWordings(limit);
      expect(result.wordings.map((w) => w.item)).toEqual(items);
      expect(result.hasMore).toBe(hasMore);
    },
  );

  it('names the line to act on', async () => {
    responses = [{ data: [row('sumac', 3)], error: null }];
    const { wordings } = await listUnmatchedWordings(50);
    expect(wordings).toEqual([{ item: 'sumac', lines: 3, recipes: 1, lineId: 'id-sumac' }]);
  });

  it('throws on a failed read', async () => {
    responses = [{ data: null, error: { code: '42501', message: 'denied' } }];
    await expect(listUnmatchedWordings(50)).rejects.toThrow('load unmatched wordings');
    expect(methods(queries[0]!.calls)).toContain('limit');
  });
});

describe('loadWordingLines', () => {
  const { loadWordingLines } = queriesModule;

  it('reads nothing for no lines', async () => {
    expect((await loadWordingLines([])).size).toBe(0);
    expect(queries).toHaveLength(0);
  });

  it('gives each line its text and stored reading, with no ingredient yet', async () => {
    responses = [
      {
        data: [
          {
            id: 'a',
            original_text: '2 tbsp sumac, ground',
            quantity: 2,
            quantity_max: null,
            unit: 'tbsp',
            note: 'ground',
          },
        ],
        error: null,
      },
    ];
    const lines = await loadWordingLines(['a']);
    expect(queries[0]!.table).toBe('recipe_ingredients');
    expect(queries[0]!.calls).toContainEqual(['in', 'id', ['a']]);
    expect(lines.get('a')).toEqual({
      text: '2 tbsp sumac, ground',
      fixValues: { quantity: '2', quantityMax: '', unit: 'tbsp', ingredient: '', note: 'ground' },
    });
  });

  it('throws on a failed read', async () => {
    responses = [{ data: null, error: { code: '42501', message: 'denied' } }];
    await expect(loadWordingLines(['a'])).rejects.toThrow('load wording lines');
  });
});
