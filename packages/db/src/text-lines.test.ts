import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const NO_DATA_FOUND = 'P0002';
const INVALID_PARAMETER = '22023';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

const ids = {
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  recipe: '10000000-0000-4000-8000-000000000001',
  other: '10000000-0000-4000-8000-000000000002',
  onion: '20000000-0000-4000-8000-000000000002',
  step: '50000000-0000-4000-8000-000000000001',
  salt: '50000000-0000-4000-8000-000000000002',
  clean: '50000000-0000-4000-8000-000000000003',
  newWording: '50000000-0000-4000-8000-000000000004',
  last: '50000000-0000-4000-8000-000000000005',
  otherLine: '50000000-0000-4000-8000-000000000006',
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.editor, ids.outsider]) await createAuthUser(db, id);
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.recipes, public.canonical_ingredients,
      public.parse_corrections cascade;
  `);
  await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [ids.editor]);
  await db.query(`insert into public.recipes (id, title) values ($1, 'Soup'), ($2, 'Cake')`, [
    ids.recipe,
    ids.other,
  ]);
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'onion')`, [
    ids.onion,
  ]);
  await db.query(
    `insert into public.recipe_ingredients
       (id, recipe_id, position, section, original_text, needs_review, flag_only_unmatched, item,
        canonical_ingredient_id, quantity, unit)
     values ($1, $7, 0, null, 'Make 2X', true, false, 'make 2x', null, null, null),
            ($2, $7, 1, 'sauce', 'salt and pepper', true, false, 'salt and pepper', null, null, null),
            ($3, $7, 2, 'sauce', '1 onion', false, false, 'onion', $8, 1, null),
            ($4, $7, 3, 'sauce', 'some mace', true, true, 'mace', null, null, null),
            ($5, $7, 4, 'sauce', '2 carrots', false, false, 'carrot', null, 2, null),
            ($6, $9, 0, null, 'Other step', true, false, 'other step', null, null, null)`,
    [
      ids.step,
      ids.salt,
      ids.clean,
      ids.newWording,
      ids.last,
      ids.otherLine,
      ids.recipe,
      ids.onion,
      ids.other,
    ],
  );
});

// A first reading, as the app or the connector would send it.
const reading = { parsed: { item: 'x' }, parser_version: '1', flag_reasons: ['no-item'] };
const readings = (count: number) => JSON.stringify(Array.from({ length: count }, () => reading));

const records = async () =>
  (
    await db.query<{ kind: string; original_text: string; corrected: unknown }>(
      `select kind, original_text, corrected from public.parse_corrections order by original_text`,
    )
  ).rows;

const as = (actor: Parameters<typeof queryAs>[1], sql: string, ...params: unknown[]) =>
  queryAs(db, actor, sql, params);

const mark = (actor: Parameters<typeof queryAs>[1], lines: string[]) =>
  as(
    actor,
    'select public.mark_lines_not_ingredient($1::uuid[], $2::jsonb) as v',
    `{${lines.join(',')}}`,
    readings(lines.length),
  );

interface Line {
  id: string;
  position: number;
  section: string | null;
  original_text: string;
  kind: string;
  needs_review: boolean;
  item: string | null;
  canonical_ingredient_id: string | null;
}

const lines = async (recipe = ids.recipe) =>
  (
    await db.query<Line>(
      `select id, position, section, original_text, kind, needs_review, item, canonical_ingredient_id
       from public.recipe_ingredients where recipe_id = $1 order by position`,
      [recipe],
    )
  ).rows;

const kindOf = async (id: string) =>
  (await db.query<Line>('select * from public.recipe_ingredients where id = $1', [id])).rows[0]!;

const part = (text: string, extra: Record<string, unknown> = {}) => ({
  original_text: text,
  quantity: null,
  quantity_max: null,
  unit: null,
  canonical_ingredient_id: null,
  note: null,
  needs_review: true,
  item: text,
  flag_only_unmatched: true,
  ...extra,
});

describe('recipe_ingredients.kind', () => {
  it('defaults to ingredient', async () => {
    expect((await kindOf(ids.clean)).kind).toBe('ingredient');
  });

  it.each([
    ['an unknown kind', `kind = 'step'`],
    ['a flagged text line', `kind = 'text'`],
    ['a text line with an item', `kind = 'text', needs_review = false`],
  ])('refuses %s', async (_name, set) => {
    await expect(
      db.query(`update public.recipe_ingredients set ${set} where id = $1`, [ids.clean]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('mark_lines_not_ingredient', () => {
  it('marks To fix lines as text and takes them out of To fix', async () => {
    const result = await mark(user(ids.editor), [ids.step, ids.salt]);
    expect((result.rows[0] as { v: number }).v).toBe(2);
    expect(await kindOf(ids.step)).toMatchObject({
      kind: 'text',
      needs_review: false,
      item: null,
      canonical_ingredient_id: null,
      original_text: 'Make 2X',
    });
    const left = await db.query('select id from public.lines_to_fix');
    expect(left.rows.map((r) => (r as { id: string }).id)).toEqual([ids.otherLine]);
    const summary = await db.query<{ flagged_lines: number }>(
      'select flagged_lines from public.attention_summary',
    );
    expect(summary.rows[0]!.flagged_lines).toBe(1);
  });

  it.each([
    ['a line that is not flagged', ids.clean],
    ['a new wording', ids.newWording],
    ['a line that does not exist', '99999999-0000-4000-8000-000000000001'],
  ])('refuses %s and changes nothing', async (_name, id) => {
    await expect(mark(user(ids.editor), [ids.step, id])).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
    expect((await kindOf(ids.step)).kind).toBe('ingredient');
  });

  it.each([
    ['a line twice', [ids.step, ids.step]],
    ['no lines', []],
    [
      '51 lines',
      Array.from(
        { length: 51 },
        (_, i) => `60000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      ),
    ],
  ])('refuses %s', async (_name, list) => {
    await expect(mark(user(ids.editor), list)).rejects.toMatchObject({ code: INVALID_PARAMETER });
  });

  it('does not see lines for a person with no member row', async () => {
    await expect(mark(user(ids.outsider), [ids.step])).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
    expect((await kindOf(ids.step)).kind).toBe('ingredient');
  });

  it('is open to authenticated only', async () => {
    await expect(mark(anon, [ids.step])).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    await expect(mark(service, [ids.step])).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('the correction records', () => {
  it('records each marked line as reported_wrong, with its text', async () => {
    await mark(user(ids.editor), [ids.step, ids.salt]);
    expect(await records()).toEqual([
      { kind: 'reported_wrong', original_text: 'Make 2X', corrected: null },
      { kind: 'reported_wrong', original_text: 'salt and pepper', corrected: null },
    ]);
  });

  it('records the replaced line of a split as line_edited', async () => {
    await as(
      user(ids.editor),
      'select public.split_ingredient_lines($1::jsonb)',
      JSON.stringify([
        { line_id: ids.salt, correction: reading, parts: [part('salt'), part('pepper')] },
      ]),
    );
    expect(await records()).toEqual([
      { kind: 'line_edited', original_text: 'salt and pepper', corrected: null },
    ]);
  });

  it('records nothing when a call is refused', async () => {
    await expect(mark(user(ids.editor), [ids.step, ids.clean])).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
    expect(await records()).toEqual([]);
  });

  it.each([
    ['too few', readings(0)],
    ['one without a parser version', JSON.stringify([{ parsed: {}, flag_reasons: [] }])],
  ])('refuses %s', async (_name, corrections) => {
    await expect(
      as(
        user(ids.editor),
        'select public.mark_lines_not_ingredient($1::uuid[], $2::jsonb)',
        `{${ids.step}}`,
        corrections,
      ),
    ).rejects.toMatchObject({ code: INVALID_PARAMETER });
  });
});

describe('mark_lines_not_ingredient with only_to_fix false', () => {
  const any = (actor: Parameters<typeof queryAs>[1], lines: string[]) =>
    as(
      actor,
      'select public.mark_lines_not_ingredient($1::uuid[], $2::jsonb, false) as v',
      `{${lines.join(',')}}`,
      readings(lines.length),
    );

  it('marks a line that is not flagged, and refuses a text line', async () => {
    await any(user(ids.editor), [ids.clean]);
    expect(await kindOf(ids.clean)).toMatchObject({
      kind: 'text',
      item: null,
      canonical_ingredient_id: null,
    });
    await expect(any(user(ids.editor), [ids.clean])).rejects.toMatchObject({ code: NO_DATA_FOUND });
  });

  it('is still closed to a person with no member row, anon, and service_role', async () => {
    await expect(any(user(ids.outsider), [ids.clean])).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
    await expect(any(anon, [ids.clean])).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    await expect(any(service, [ids.clean])).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    expect((await kindOf(ids.clean)).kind).toBe('ingredient');
  });
});

describe('make_line_ingredient', () => {
  const undo = (actor: Parameters<typeof queryAs>[1], id: string, item = 'Make  2X') =>
    as(actor, 'select public.make_line_ingredient($1, $2)', id, item);

  it('puts a text line back in To fix', async () => {
    await mark(user(ids.editor), [ids.step]);
    await undo(user(ids.editor), ids.step);
    expect(await kindOf(ids.step)).toMatchObject({
      kind: 'ingredient',
      needs_review: true,
      item: 'make 2x',
    });
    const queue = await db.query('select id from public.lines_to_fix where id = $1', [ids.step]);
    expect(queue.rows).toHaveLength(1);
  });

  it('refuses a line that is not text, and a long item', async () => {
    await expect(undo(user(ids.editor), ids.clean)).rejects.toMatchObject({ code: NO_DATA_FOUND });
    await mark(user(ids.editor), [ids.step]);
    await expect(undo(user(ids.editor), ids.step, 'x'.repeat(101))).rejects.toMatchObject({
      code: INVALID_PARAMETER,
    });
    await expect(undo(user(ids.outsider), ids.step)).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
  });

  it('is open to authenticated only', async () => {
    await expect(undo(anon, ids.step)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    await expect(undo(service, ids.step)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});

describe('split_ingredient_lines', () => {
  const split = (actor: Parameters<typeof queryAs>[1], splits: unknown) =>
    as(
      actor,
      'select public.split_ingredient_lines($1::jsonb) as v',
      JSON.stringify(
        Array.isArray(splits) ? splits.map((s) => ({ correction: reading, ...s })) : splits,
      ),
    );

  it('replaces a line by its parts, in place, and moves the lines after it', async () => {
    const result = await split(user(ids.editor), [
      { line_id: ids.salt, parts: [part('salt'), part('pepper'), part('  oil  ')] },
    ]);
    expect((result.rows[0] as { v: number }).v).toBe(1);
    const all = await lines();
    expect(all.map((l) => [l.position, l.original_text, l.section])).toEqual([
      [0, 'Make 2X', null],
      [1, 'salt', 'sauce'],
      [2, 'pepper', 'sauce'],
      [3, 'oil', 'sauce'],
      [4, '1 onion', 'sauce'],
      [5, 'some mace', 'sauce'],
      [6, '2 carrots', 'sauce'],
    ]);
    expect((await lines(ids.other)).map((l) => l.position)).toEqual([0]);
  });

  it('splits two lines of one recipe in one call', async () => {
    await split(user(ids.editor), [
      { line_id: ids.step, parts: [part('a'), part('b')] },
      { line_id: ids.salt, parts: [part('salt'), part('pepper')] },
    ]);
    expect((await lines()).map((l) => l.original_text)).toEqual([
      'a',
      'b',
      'salt',
      'pepper',
      '1 onion',
      'some mace',
      '2 carrots',
    ]);
  });

  it.each([
    ['a line that is not in To fix', ids.clean, [part('a'), part('b')]],
    ['a missing line', '99999999-0000-4000-8000-000000000001', [part('a'), part('b')]],
  ])('refuses %s and saves nothing', async (_name, id, parts) => {
    await expect(
      split(user(ids.editor), [
        { line_id: ids.step, parts: [part('x'), part('y')] },
        { line_id: id, parts },
      ]),
    ).rejects.toMatchObject({ code: NO_DATA_FOUND });
    expect((await lines()).map((l) => l.original_text)).toContain('Make 2X');
    expect(await lines()).toHaveLength(5);
  });

  it('refuses the same line twice in one call', async () => {
    await expect(
      split(user(ids.editor), [
        { line_id: ids.step, parts: [part('a'), part('b')] },
        { line_id: ids.step, parts: [part('c'), part('d')] },
      ]),
    ).rejects.toMatchObject({ code: NO_DATA_FOUND });
    expect(await lines()).toHaveLength(5);
  });

  it.each([
    ['one part', [part('a')]],
    ['five parts', ['a', 'b', 'c', 'd', 'e'].map((t) => part(t))],
    ['a blank part', [part('a'), part('   ')]],
    ['a part over 300', [part('a'), part('x'.repeat(301))]],
  ])('refuses %s', async (_name, parts) => {
    await expect(split(user(ids.editor), [{ line_id: ids.step, parts }])).rejects.toMatchObject({
      code: INVALID_PARAMETER,
    });
  });

  it('refuses bad shapes', async () => {
    await expect(split(user(ids.editor), { a: 1 })).rejects.toMatchObject({
      code: INVALID_PARAMETER,
    });
    await expect(split(user(ids.editor), [])).rejects.toMatchObject({ code: INVALID_PARAMETER });
    await expect(split(user(ids.editor), [{ line_id: ids.step }])).rejects.toMatchObject({
      code: INVALID_PARAMETER,
    });
  });

  it('does not see lines for a person with no member row', async () => {
    await expect(
      split(user(ids.outsider), [{ line_id: ids.step, parts: [part('a'), part('b')] }]),
    ).rejects.toMatchObject({ code: NO_DATA_FOUND });
  });

  it('is open to authenticated only', async () => {
    const body = [{ line_id: ids.step, parts: [part('a'), part('b')] }];
    await expect(split(anon, body)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    await expect(split(service, body)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});

describe('create_catalog_ingredients', () => {
  const create = (actor: Parameters<typeof queryAs>[1], items: unknown) =>
    as(actor, 'select public.create_catalog_ingredients($1::jsonb) as v', JSON.stringify(items));

  it('adds ingredients with aliases and a buy-as kind', async () => {
    const result = await create(user(ids.editor), [
      {
        name: '  Smoked   Paprika ',
        food_group: 'herb_spice',
        buy_as: 'pantry',
        aliases: ['Pimenton', 'pimenton'],
      },
      { name: 'oat milk' },
    ]);
    const made = (result.rows[0] as { v: { id: string; name: string }[] }).v;
    expect(made.map((m) => m.name)).toEqual(['smoked paprika', 'oat milk']);
    const row = await db.query<{
      food_group: string;
      shelf_life_class: string;
      buy_as: string | null;
    }>(
      `select food_group, shelf_life_class, buy_as from public.canonical_ingredients where name = 'smoked paprika'`,
    );
    expect(row.rows[0]).toEqual({
      food_group: 'herb_spice',
      shelf_life_class: 'long_life',
      buy_as: 'pantry',
    });
    const aliases = await db.query(`select alias from public.ingredient_aliases`);
    expect(aliases.rows).toEqual([{ alias: 'pimenton' }]);
  });

  it.each([
    ['a name that is a name', [{ name: 'Onion' }]],
    ['an alias that is a name', [{ name: 'leek', aliases: ['onion'] }]],
    ['the same name twice', [{ name: 'leek' }, { name: 'leek' }]],
  ])('refuses %s and saves nothing', async (_name, items) => {
    await expect(create(user(ids.editor), items)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    const count = await db.query<{ n: number }>(
      'select count(*)::int as n from public.canonical_ingredients',
    );
    expect(count.rows[0]!.n).toBe(1);
  });

  it('refuses a name that is an existing alias', async () => {
    await create(user(ids.editor), [{ name: 'leek', aliases: ['allium'] }]);
    await expect(create(user(ids.editor), [{ name: 'allium' }])).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    await expect(
      create(user(ids.editor), [{ name: 'chive', aliases: ['allium'] }]),
    ).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
  });

  it.each([
    ['a blank name', [{ name: '  ' }]],
    ['a name over 100', [{ name: 'x'.repeat(101) }]],
    ['a control character', [{ name: 'a\u0007b' }]],
    ['a C1 control character', [{ name: 'a\u009fb' }]],
    ['a delete character in an alias', [{ name: 'leek', aliases: ['a\u007fb'] }]],
    ['a null alias', [{ name: 'leek', aliases: [null] }]],
    ['11 repeated aliases', [{ name: 'leek', aliases: Array.from({ length: 11 }, () => 'a') }]],
    ['an alias equal to the name', [{ name: 'leek', aliases: ['LEEK'] }]],
    ['11 aliases', [{ name: 'leek', aliases: Array.from({ length: 11 }, (_, i) => `a${i}`) }]],
    ['51 items', Array.from({ length: 51 }, (_, i) => ({ name: `item ${i}` }))],
    ['not an array', { name: 'leek' }],
  ])('refuses %s', async (_name, items) => {
    await expect(create(user(ids.editor), items)).rejects.toMatchObject({
      code: INVALID_PARAMETER,
    });
  });

  it('is refused for a person with no member row, anon, and service_role', async () => {
    await expect(create(user(ids.outsider), [{ name: 'leek' }])).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
    await expect(create(anon, [{ name: 'leek' }])).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
    await expect(create(service, [{ name: 'leek' }])).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('marked lines and the corrections export', () => {
  const exported = async () =>
    (
      await db.query<{ original_text: string }>(
        'select original_text from public.fixture_export_lines order by original_text',
      )
    ).rows.map((r) => r.original_text);
  const report = (id: string) =>
    as(
      user(ids.editor),
      `select public.record_line_correction($1, 'reported_wrong', '{}'::jsonb, null, '1', null)`,
      id,
    );
  const setSwitch = (on: boolean) =>
    db.query('update public.recipes set exclude_from_fixtures = $1', [on]);

  it('never exports a marked line, also after the recipe switch changes', async () => {
    await mark(user(ids.editor), [ids.step]);
    await report(ids.salt);
    expect(await exported()).toEqual(['salt and pepper']);
    await setSwitch(true);
    expect(await exported()).toEqual([]);
    await setSwitch(false);
    expect(await exported()).toEqual(['salt and pepper']);
  });

  it('takes back the earlier corrections of a line when it is marked', async () => {
    await report(ids.step);
    expect(await exported()).toEqual(['Make 2X']);
    await mark(user(ids.editor), [ids.step]);
    expect(await exported()).toEqual([]);
  });

  it('takes back a correction that a save unlinked from the line', async () => {
    await report(ids.step);
    await db.query('update public.parse_corrections set recipe_ingredient_id = null');
    await mark(user(ids.editor), [ids.step]);
    expect(await exported()).toEqual([]);
  });

  it('keeps out a record made while the line is text', async () => {
    await mark(user(ids.editor), [ids.step]);
    await db.query('delete from public.parse_corrections');
    await as(
      user(ids.editor),
      `select public.record_line_correction($1, 'line_edited', '{}'::jsonb, null, '1', null)`,
      ids.step,
    );
    expect(await exported()).toEqual([]);
  });
});

describe('recipe_list and text lines', () => {
  it('counts a recipe with only text lines as missing ingredients', async () => {
    const missing = async () =>
      (
        await db.query<{ missing_ingredients: boolean }>(
          'select missing_ingredients from public.recipe_list where id = $1',
          [ids.other],
        )
      ).rows[0]!.missing_ingredients;
    expect(await missing()).toBe(false);
    await mark(user(ids.editor), [ids.otherLine]);
    expect(await missing()).toBe(true);
  });
});

describe('save_recipe and text lines', () => {
  it('keeps a text line a text line when the recipe is saved again', async () => {
    await mark(user(ids.editor), [ids.step]);
    const rows = [
      {
        position: 0,
        original_text: 'Make 2X',
        needs_review: true,
        item: 'make 2x',
        canonical_ingredient_id: ids.onion,
      },
      { position: 1, original_text: '1 onion', item: 'onion' },
    ];
    await as(
      user(ids.editor),
      'select public.save_recipe($1::jsonb, $2::jsonb)',
      JSON.stringify({ id: ids.recipe, title: 'Soup' }),
      JSON.stringify(rows),
    );
    const saved = await lines();
    expect(saved[0]).toMatchObject({
      kind: 'text',
      needs_review: false,
      item: null,
      canonical_ingredient_id: null,
    });
    expect(saved[1]).toMatchObject({ kind: 'ingredient', item: 'onion' });
  });

  it('makes an edited text line an ingredient', async () => {
    await mark(user(ids.editor), [ids.step]);
    await as(
      user(ids.editor),
      'select public.save_recipe($1::jsonb, $2::jsonb)',
      JSON.stringify({ id: ids.recipe, title: 'Soup' }),
      JSON.stringify([{ position: 0, original_text: '2 onions', item: 'onion' }]),
    );
    expect((await lines())[0]).toMatchObject({ kind: 'ingredient' });
  });
});
