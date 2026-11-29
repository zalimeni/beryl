import { describe, expect, it } from 'vitest';
import type { Db } from './db';
import { runTool, ToolInputError } from './tools';

const L1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const L2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const R1 = 'cccccccc-0000-4000-8000-000000000001';
const ONION = 'bbbbbbbb-0000-4000-8000-000000000001';

function fakeDb(tables: Record<string, unknown[]>, saved: number | Error = 1) {
  const queries: { table: string; params: URLSearchParams }[] = [];
  const calls: { fn: string; args: unknown }[] = [];
  const db: Db = {
    select: async (table, params) => {
      queries.push({ table, params });
      return tables[table] ?? [];
    },
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (saved instanceof Error) throw saved;
      return saved;
    },
  };
  return { db, queries, calls };
}

const lines = [
  { id: L1, original_text: '2 onions or shallots', canonical_ingredient_id: null },
  { id: L2, original_text: '1 leek or two', canonical_ingredient_id: null },
];
const catalog = [
  { id: ONION, name: 'onion', ingredient_aliases: [{ alias: 'brown onion' }] },
  { id: 'bbbbbbbb-0000-4000-8000-000000000002', name: 'leek', ingredient_aliases: [] },
];

describe('get_fix_queue', () => {
  const tables = {
    lines_to_fix: [
      { id: L1, recipe_id: R1, position: 0, original_text: '2 onions or shallots', unit: 'bogus' },
    ],
    recipes: [{ id: R1, title: 'Soup' }],
    canonical_ingredients: catalog,
  };

  it('lists open lines with flags, candidates, and the recipe', async () => {
    const { db, queries } = fakeDb(tables);
    const result = (await runTool(db, 'get_fix_queue', {})) as {
      lines: Record<string, unknown>[];
      next_cursor: string | null;
    };
    expect(queries[0]?.table).toBe('lines_to_fix');
    expect(queries[0]?.params.get('limit')).toBe('51');
    const line = result.lines[0]!;
    expect(line).toMatchObject({ line_id: L1, recipe_id: R1, unit: null });
    expect(line['flags']).toContain('unmatched-item');
    expect(line['candidates']).toContainEqual({ id: ONION, untrusted: { name: 'onion' } });
    expect(line['untrusted']).toMatchObject({ recipe_title: 'Soup' });
    expect(result.next_cursor).toBeNull();
  });

  it('filters by recipe and pages', async () => {
    const many = Array.from({ length: 3 }, () => tables.lines_to_fix[0]);
    const { db, queries } = fakeDb({ ...tables, lines_to_fix: many });
    const result = (await runTool(db, 'get_fix_queue', { recipe_id: R1, limit: 2 })) as {
      lines: unknown[];
      next_cursor: string | null;
    };
    expect(queries[0]?.params.get('recipe_id')).toBe(`eq.${R1}`);
    expect(result.lines).toHaveLength(2);
    expect(result.next_cursor).toBe('p:2');
  });

  it('skips the other reads when the list is empty', async () => {
    const { db, queries } = fakeDb({});
    expect(await runTool(db, 'get_fix_queue', {})).toMatchObject({ lines: [], next_cursor: null });
    expect(queries).toHaveLength(1);
  });

  it.each([
    [{ recipe_id: 'x' }, /recipe_id/],
    [{ limit: 51 }, /limit/],
    [{ other: 1 }, /unknown argument/],
  ])('refuses %j', async (args, message) => {
    await expect(runTool(fakeDb({}).db, 'get_fix_queue', args)).rejects.toThrow(message);
  });
});

describe('fix_lines', () => {
  const tables = {
    lines_to_fix: lines,
    canonical_ingredients: [{ id: ONION, name: 'onion' }],
    ingredient_aliases: [
      { alias: 'brown onion', canonical_ingredients: { id: ONION, name: 'onion' } },
    ],
  };

  it('saves a batch through fix_lines_batch, with text and first reading built here', async () => {
    const { db, calls } = fakeDb(tables, 2);
    const result = await runTool(db, 'fix_lines', {
      fixes: [
        { line_id: L1, amount: '2', unit: '', ingredient_id: ONION, note: 'or shallots' },
        { line_id: L2, amount: '1', ingredient: 'brown onion' },
      ],
    });
    expect(result).toMatchObject({ saved: 2, line_ids: [L1, L2] });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.fn).toBe('fix_lines_batch');
    const sent = (calls[0]?.args as { fixes: Record<string, unknown>[] }).fixes;
    expect(sent[0]).toMatchObject({
      line_id: L1,
      original_text: '2 onion, or shallots',
      reading: { quantity: 2, canonical_ingredient_id: ONION, note: 'or shallots' },
    });
    expect(sent[0]!['correction']).toMatchObject({ parser_version: expect.any(String) });
    expect(sent[1]).toMatchObject({ original_text: '1 brown onion', item: 'brown onion' });
  });

  it('refuses a line that is not in To fix, and saves nothing', async () => {
    const { db, calls } = fakeDb({ ...tables, lines_to_fix: [lines[0]] });
    const run = runTool(db, 'fix_lines', {
      fixes: [
        { line_id: L1, ingredient_id: ONION },
        { line_id: L2, ingredient_id: ONION },
      ],
    });
    await expect(run).rejects.toThrow(new RegExp(`Nothing was saved.*${L2}.*not in To fix`));
    expect(calls).toHaveLength(0);
  });

  it('refuses an unknown ingredient name and an unknown id, and never creates one', async () => {
    const { db, calls } = fakeDb(tables);
    await expect(
      runTool(db, 'fix_lines', { fixes: [{ line_id: L1, ingredient: 'saffron' }] }),
    ).rejects.toThrow(/not in the catalog/);
    await expect(
      runTool(db, 'fix_lines', {
        fixes: [{ line_id: L1, ingredient_id: 'bbbbbbbb-0000-4000-8000-0000000000ff' }],
      }),
    ).rejects.toThrow(/not in the catalog/);
    expect(calls).toHaveLength(0);
  });

  it('quotes names in the catalog lookup', async () => {
    const { db, queries } = fakeDb(tables);
    await runTool(db, 'fix_lines', { fixes: [{ line_id: L1, ingredient: 'salt, "fine")' }] }).catch(
      () => undefined,
    );
    const lookup = queries.find((q) => q.table === 'canonical_ingredients' && q.params.has('name'));
    expect(lookup?.params.get('name')).toBe('in.("salt, \\"fine\\")")');
  });

  it('turns a validation error into a tool input error, and a database failure into a plain one', async () => {
    await expect(
      runTool(fakeDb(tables).db, 'fix_lines', {
        fixes: [{ line_id: L1, amount: 'lots', ingredient: '' }],
      }),
    ).rejects.toBeInstanceOf(ToolInputError);
    const failing = fakeDb(tables, new Error('boom'));
    await expect(
      runTool(failing.db, 'fix_lines', { fixes: [{ line_id: L1, ingredient_id: ONION }] }),
    ).rejects.toThrow('boom');
  });
});
