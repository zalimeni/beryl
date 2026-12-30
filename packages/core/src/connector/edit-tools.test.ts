import { describe, expect, it } from 'vitest';
import type { Db } from './db';
import { parseMarkLines, parseNewIngredients, parseSplits } from './fix';
import { ingredientSummaries } from './shape';
import { runTool, TOOL_DEFINITIONS, ToolInputError } from './tools';

const L1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const L2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const R1 = 'cccccccc-0000-4000-8000-000000000001';
const SALT = 'bbbbbbbb-0000-4000-8000-000000000001';

function fakeDb(tables: Record<string, unknown[]>, answer: unknown = 1) {
  const queries: { table: string; params: URLSearchParams }[] = [];
  const calls: { fn: string; args: unknown }[] = [];
  const db: Db = {
    select: async (table, params) => {
      queries.push({ table, params });
      return tables[table] ?? [];
    },
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { db, queries, calls };
}

describe('the write tools say that the person must approve', () => {
  it.each(['fix_lines', 'mark_not_ingredient', 'split_lines', 'create_ingredients'])(
    '%s is a write that asks for approval',
    (name) => {
      const tool = TOOL_DEFINITIONS.find((t) => t.name === name)!;
      expect(tool.annotations.readOnlyHint).toBe(false);
      expect(tool.description).toMatch(/after the person approved/);
    },
  );
});

describe('tools that replace or hide a line', () => {
  it.each(['mark_not_ingredient', 'split_lines'])('%s is marked destructive', (name) => {
    const tool = TOOL_DEFINITIONS.find((t) => t.name === name)!;
    expect(tool.annotations.destructiveHint).toBe(true);
  });
});

describe('mark_not_ingredient', () => {
  it('marks lines that are in To fix, in one call', async () => {
    const { db, calls } = fakeDb(
      {
        lines_to_fix: [
          { id: L1, original_text: 'Method', canonical_ingredient_id: null },
          { id: L2, original_text: 'Serves 4', canonical_ingredient_id: null },
        ],
      },
      2,
    );
    const result = await runTool(db, 'mark_not_ingredient', { line_ids: [L1, L2.toUpperCase()] });
    expect(result).toMatchObject({ marked: 2, line_ids: [L1, L2] });
    expect(calls).toMatchObject([
      {
        fn: 'mark_lines_not_ingredient',
        args: {
          line_ids: [L1, L2],
          corrections: [
            { parsed: expect.any(Object), parser_version: expect.any(String) },
            { parsed: expect.any(Object), parser_version: expect.any(String) },
          ],
        },
      },
    ]);
  });

  it('saves nothing when one line is not in To fix', async () => {
    const { db, calls } = fakeDb({ lines_to_fix: [{ id: L1 }] });
    await expect(runTool(db, 'mark_not_ingredient', { line_ids: [L1, L2] })).rejects.toThrow(
      /Nothing was saved/,
    );
    expect(calls).toEqual([]);
  });

  it.each([
    ['unknown argument', { line_ids: [L1], extra: 1 }],
    ['no lines', { line_ids: [] }],
    ['a bad id', { line_ids: ['nope'] }],
    ['a line twice', { line_ids: [L1, L1] }],
    ['51 lines', { line_ids: Array.from({ length: 51 }, () => L1) }],
    ['not a list', { line_ids: L1 }],
  ])('refuses %s', (_name, args) => {
    expect(() => parseMarkLines(args)).toThrow();
  });
});

describe('split_lines', () => {
  const tables = {
    lines_to_fix: [
      { id: L1, recipe_id: R1, original_text: 'salt and pepper', canonical_ingredient_id: null },
    ],
    recipe_ingredients: [{ id: L1, recipe_id: R1, section: 'sauce' }],
    canonical_ingredients: [{ id: SALT, name: 'salt', ingredient_aliases: [] }],
  };

  it('reads each part with the parser and the catalog, then saves them together', async () => {
    const { db, calls } = fakeDb(tables);
    const result = await runTool(db, 'split_lines', {
      splits: [{ line_id: L1, parts: [' 1 tsp salt ', 'pepper'] }],
    });
    expect(result).toMatchObject({ split: 1, line_ids: [L1] });
    const call = calls[0]!;
    expect(call.fn).toBe('split_ingredient_lines');
    expect(call.args).toMatchObject({
      splits: [{ correction: { parser_version: expect.any(String) } }],
    });
    const parts = (call.args as { splits: { parts: Record<string, unknown>[] }[] }).splits[0]!
      .parts;
    expect(parts[0]).toMatchObject({
      original_text: '1 tsp salt',
      canonical_ingredient_id: SALT,
      needs_review: false,
    });
    // Not in the catalog: flagged as a new wording, as in the app.
    expect(parts[1]).toMatchObject({
      original_text: 'pepper',
      canonical_ingredient_id: null,
      needs_review: true,
      flag_only_unmatched: true,
    });
    expect(Object.keys(parts[0]!).sort()).toEqual(
      [
        'canonical_ingredient_id',
        'flag_only_unmatched',
        'item',
        'needs_review',
        'note',
        'original_text',
        'quantity',
        'quantity_max',
        'unit',
      ].sort(),
    );
  });

  it('refuses a line that is not in To fix and a part that is a heading, saving nothing', async () => {
    const { db, calls } = fakeDb(tables);
    await expect(
      runTool(db, 'split_lines', {
        splits: [
          { line_id: L1, parts: ['For the sauce:', 'salt'] },
          { line_id: L2, parts: ['a', 'b'] },
        ],
      }),
    ).rejects.toThrow(/Nothing was saved.*section heading.*not in To fix/);
    expect(calls).toEqual([]);
  });

  it.each([
    ['one part', { splits: [{ line_id: L1, parts: ['a'] }] }],
    ['five parts', { splits: [{ line_id: L1, parts: ['a', 'b', 'c', 'd', 'e'] }] }],
    ['a blank part', { splits: [{ line_id: L1, parts: ['a', '  '] }] }],
    ['a part over 300', { splits: [{ line_id: L1, parts: ['a', 'x'.repeat(301)] }] }],
    ['a newline in a part', { splits: [{ line_id: L1, parts: ['a', 'b\nc'] }] }],
    ['an unknown field', { splits: [{ line_id: L1, parts: ['a', 'b'], note: 'x' }] }],
    [
      'the same line twice',
      {
        splits: [
          { line_id: L1, parts: ['a', 'b'] },
          { line_id: L1, parts: ['a', 'b'] },
        ],
      },
    ],
    ['an unknown argument', { splits: [{ line_id: L1, parts: ['a', 'b'] }], x: 1 }],
    [
      '51 splits',
      { splits: Array.from({ length: 51 }, () => ({ line_id: L1, parts: ['a', 'b'] })) },
    ],
  ])('refuses %s', (_name, args) => {
    expect(() => parseSplits(args)).toThrow();
  });
});

describe('create_ingredients', () => {
  it('checks names and aliases against the catalog, then adds them together', async () => {
    const { db, calls } = fakeDb({}, [{ id: SALT, name: 'smoked paprika' }]);
    const result = (await runTool(db, 'create_ingredients', {
      ingredients: [
        {
          name: ' Smoked  Paprika',
          food_group: 'herb_spice',
          buy_as: 'pantry',
          aliases: ['Pimenton'],
        },
      ],
    })) as { created: number; ingredients: unknown[] };
    expect(result.created).toBe(1);
    expect(result.ingredients).toEqual([
      { ingredient_id: SALT, untrusted: { name: 'smoked paprika' } },
    ]);
    expect(calls).toEqual([
      {
        fn: 'create_catalog_ingredients',
        args: {
          items: [
            {
              name: 'smoked paprika',
              food_group: 'herb_spice',
              buy_as: 'pantry',
              aliases: ['pimenton'],
            },
          ],
        },
      },
    ]);
  });

  it('refuses a name or alias that already exists, saving nothing', async () => {
    const { db, calls } = fakeDb({
      canonical_ingredients: [{ name: 'salt' }],
      ingredient_aliases: [{ alias: 'pimenton' }],
    });
    await expect(
      runTool(db, 'create_ingredients', {
        ingredients: [{ name: 'salt' }, { name: 'paprika', aliases: ['pimenton'] }],
      }),
    ).rejects.toThrow(/Nothing was saved.*"salt".*"pimenton"/);
    expect(calls).toEqual([]);
  });

  it.each([
    ['a blank name', { ingredients: [{ name: ' ' }] }],
    ['a name over 100', { ingredients: [{ name: 'x'.repeat(101) }] }],
    ['a control character', { ingredients: [{ name: 'a\u0007' }] }],
    ['a bad food group', { ingredients: [{ name: 'a', food_group: 'meat' }] }],
    ['a bad buy-as kind', { ingredients: [{ name: 'a', buy_as: 'sometimes' }] }],
    ['an unknown field', { ingredients: [{ name: 'a', price: 1 }] }],
    ['an alias equal to the name', { ingredients: [{ name: 'a', aliases: ['A'] }] }],
    [
      '11 aliases',
      { ingredients: [{ name: 'a', aliases: Array.from({ length: 11 }, (_, i) => `b${i}`) }] },
    ],
    ['a name used twice', { ingredients: [{ name: 'a' }, { name: 'a' }] }],
    ['51 ingredients', { ingredients: Array.from({ length: 51 }, (_, i) => ({ name: `n${i}` })) }],
  ])('refuses %s', (_name, args) => {
    expect(() => parseNewIngredients(args)).toThrow();
  });

  it('turns an input error into a tool error', async () => {
    const { db } = fakeDb({});
    await expect(runTool(db, 'create_ingredients', { ingredients: [] })).rejects.toBeInstanceOf(
      ToolInputError,
    );
  });
});

describe('reads and text lines', () => {
  const lines = [
    { recipe_id: R1, position: 0, section: null, original_text: '1 onion', kind: 'ingredient' },
    { recipe_id: R1, position: 1, section: null, original_text: 'Method', kind: 'text' },
  ];

  it('get_recipe marks a text line outside untrusted', async () => {
    const { db, queries } = fakeDb({
      recipes: [{ id: R1, title: 'Soup' }],
      recipe_ingredients: lines,
    });
    const result = (await runTool(db, 'get_recipe', { id: R1 })) as {
      recipe: { text_lines: unknown; untrusted: { ingredients: unknown } };
    };
    expect(result.recipe.text_lines).toEqual([{ index: 1, text: true }]);
    expect(result.recipe.untrusted.ingredients).toEqual([
      { section: null, text: '1 onion' },
      { section: null, text: 'Method' },
    ]);
    expect(queries.map((q) => q.params.get('select')).join(' ')).toContain('original_text,kind');
  });

  it('leaves a text line out of the search summary', () => {
    const summaries = ingredientSummaries([
      { recipe_id: R1, item: 'onion', kind: 'ingredient' },
      { recipe_id: R1, item: 'method', kind: 'text' },
    ]);
    expect(summaries.get(R1)).toBe('onion');
  });
});
