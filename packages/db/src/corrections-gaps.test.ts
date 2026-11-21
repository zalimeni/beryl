import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

/*
 * Migration 20261115120000_corrections_gaps.sql (issues #95 and #69):
 * match_ingredient_line, create_ingredient_for_line, and
 * save_recipe_recording_edits. Each fix and its record happen in one call,
 * so they succeed or fail together.
 */

const INSUFFICIENT_PRIVILEGE = '42501';
const NO_DATA_FOUND = 'P0002';
const INVALID_PARAMETER = '22023';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
  recipe: '10000000-0000-4000-8000-000000000001',
  privateRecipe: '10000000-0000-4000-8000-000000000002',
  tomato: '20000000-0000-4000-8000-000000000001',
  onion: '20000000-0000-4000-8000-000000000002',
  line: '50000000-0000-4000-8000-000000000001',
  line2: '50000000-0000-4000-8000-000000000002',
  privateLine: '50000000-0000-4000-8000-000000000003',
  missing: '99999999-0000-4000-8000-000000000001',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
  outsider: user(ids.outsider),
  anon,
  service,
} satisfies Record<string, Actor>;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.groceries, ids.outsider]) {
    await createAuthUser(db, id);
  }
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.recipes, public.canonical_ingredients,
      public.parse_corrections cascade;
  `);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
  );
  await db.query(
    `insert into public.recipes (id, title, exclude_from_fixtures)
     values ($1, 'Open recipe', false), ($2, 'Private recipe', true)`,
    [ids.recipe, ids.privateRecipe],
  );
  await db.query(
    `insert into public.canonical_ingredients (id, name) values ($1, 'tomato'), ($2, 'onion')`,
    [ids.tomato, ids.onion],
  );
  await db.query(
    `insert into public.recipe_ingredients (id, recipe_id, position, original_text, needs_review, quantity)
     values ($1, $4, 0, '2 tomatos', true, 2),
            ($2, $4, 1, '1 onoin', true, 1),
            ($3, $5, 0, '3 secret herbs', true, 3)`,
    [ids.line, ids.line2, ids.privateLine, ids.recipe, ids.privateRecipe],
  );
});

afterAll(async () => {
  await db.close();
});

const PARSED = { quantity: 2, unit: null, item: 'tomatos', flagReasons: [] };
const context = (over: Record<string, unknown> = {}) => ({
  parsed: PARSED,
  parser_version: '2',
  flag_reasons: ['unmatched-item'],
  ...over,
});

async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}
const corrections = () =>
  rows(
    `select kind::text, original_text, recipe_id, corrected, flag_reasons, exportable
     from public.parse_corrections order by created_at, kind`,
  );
const lineState = (id: string) =>
  rows(
    `select canonical_ingredient_id, needs_review from public.recipe_ingredients where id = $1`,
    [id],
  );
const aliases = () =>
  rows(`select alias, canonical_ingredient_id from public.ingredient_aliases order by alias`);

const match = (
  actor: Actor,
  lineId: string,
  ingredientId: string,
  alias: string | null,
  kind = 'matched_ingredient',
  corr: unknown = context(),
) =>
  queryAs<{ result: { alias: string; also_matched: number } }>(
    db,
    actor,
    `select public.match_ingredient_line($1, $2, $3, $4::public.correction_kind, $5::jsonb) as result`,
    [lineId, ingredientId, alias, kind, JSON.stringify(corr)],
  );

const create = (
  actor: Actor,
  lineId: string,
  ingredient: unknown,
  alias: string | null,
  corr: unknown = context(),
) =>
  queryAs<{ result: Record<string, unknown> }>(
    db,
    actor,
    `select public.create_ingredient_for_line($1, $2::jsonb, $3, $4::jsonb) as result`,
    [lineId, JSON.stringify(ingredient), alias, JSON.stringify(corr)],
  );

// ---------------------------------------------------------------------
// match_ingredient_line
// ---------------------------------------------------------------------

describe('match_ingredient_line', () => {
  it.each(['admin', 'editor'] as const)(
    'as %s fixes the line and records it in one call',
    async (name) => {
      const { rows: out } = await match(actors[name], ids.line, ids.tomato, 'tomatos');
      expect(out[0]?.result).toEqual({ alias: 'added', also_matched: 0 });
      expect(await lineState(ids.line)).toEqual([
        { canonical_ingredient_id: ids.tomato, needs_review: false },
      ]);
      expect(await corrections()).toEqual([
        {
          kind: 'matched_ingredient',
          original_text: '2 tomatos',
          recipe_id: ids.recipe,
          corrected: {
            quantity: 2,
            quantityMax: null,
            unit: null,
            note: null,
            ingredient: 'tomato',
          },
          flag_reasons: ['unmatched-item'],
          exportable: true,
        },
      ]);
      expect(await aliases()).toEqual([{ alias: 'tomatos', canonical_ingredient_id: ids.tomato }]);
    },
  );

  it.each([
    ['no wording', null, 'none'],
    ['blank wording', '   ', 'none'],
    ['the ingredient name itself', ' Tomato ', 'none'],
    ['a wording already on this ingredient', 'tomatoes', 'kept'],
    ['a wording that points to another ingredient', 'roma', 'taken'],
  ])('reports %s', async (_label, alias, expected) => {
    await db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias)
       values ($1, 'tomatoes'), ($2, 'roma')`,
      [ids.tomato, ids.onion],
    );
    const { rows: out } = await match(actors.editor, ids.line, ids.tomato, alias);
    expect(out[0]?.result).toEqual({ alias: expected, also_matched: 0 });
    // The line is fixed and recorded whatever happened to the wording.
    expect(await lineState(ids.line)).toEqual([
      { canonical_ingredient_id: ids.tomato, needs_review: false },
    ]);
    expect(await corrections()).toHaveLength(1);
    expect(await aliases()).toEqual([
      { alias: 'roma', canonical_ingredient_id: ids.onion },
      { alias: 'tomatoes', canonical_ingredient_id: ids.tomato },
    ]);
  });

  it('marks the record not exportable for a private recipe', async () => {
    await match(actors.admin, ids.privateLine, ids.tomato, null);
    expect((await corrections())[0]).toMatchObject({ exportable: false });
  });

  it('rolls back the fix and the alias when the record step fails', async () => {
    // A blank parser version passes the shape check but breaks a check
    // constraint when the record is inserted, after the line was fixed.
    await expect(
      match(actors.admin, ids.line, ids.tomato, 'tomatos', 'matched_ingredient', {
        ...context(),
        parser_version: ' ',
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    expect(await lineState(ids.line)).toEqual([
      { canonical_ingredient_id: null, needs_review: true },
    ]);
    expect(await corrections()).toEqual([]);
    expect(await aliases()).toEqual([]);
  });

  it.each([
    ['a kind that is not a match', 'fixed_reading', context()],
    ['a missing parsed reading', 'matched_ingredient', { parser_version: '2' }],
    ['a parser version that is not text', 'matched_ingredient', context({ parser_version: 2 })],
    ['reasons that are not text', 'matched_ingredient', context({ flag_reasons: [1] })],
  ])('refuses %s and changes nothing', async (_label, kind, corr) => {
    await expect(match(actors.admin, ids.line, ids.tomato, null, kind, corr)).rejects.toMatchObject(
      { code: INVALID_PARAMETER },
    );
    expect(await lineState(ids.line)).toEqual([
      { canonical_ingredient_id: null, needs_review: true },
    ]);
    expect(await corrections()).toEqual([]);
  });

  it('refuses an ingredient that does not exist', async () => {
    await expect(match(actors.admin, ids.line, ids.missing, null)).rejects.toMatchObject({
      code: FOREIGN_KEY_VIOLATION,
    });
  });

  it.each(['groceries', 'outsider'] as const)(
    'as %s is refused like a missing line',
    async (name) => {
      await expect(match(actors[name], ids.line, ids.tomato, 'tomatos')).rejects.toMatchObject({
        code: NO_DATA_FOUND,
      });
      expect(await corrections()).toEqual([]);
      expect(await aliases()).toEqual([]);
    },
  );

  it.each(['anon', 'service'] as const)('as %s is denied', async (name) => {
    await expect(match(actors[name], ids.line, ids.tomato, null)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

// ---------------------------------------------------------------------
// create_ingredient_for_line
// ---------------------------------------------------------------------

describe('create_ingredient_for_line', () => {
  it('creates the ingredient, fixes the line, and records new_ingredient', async () => {
    const { rows: out } = await create(
      actors.editor,
      ids.line2,
      { name: '  Red  Onion ', food_group: 'vegetable', shelf_life_class: 'perishable' },
      'onoin',
    );
    const result = out[0]!.result;
    expect(result).toMatchObject({ name: 'red onion', created: true, alias: 'added' });
    const made = await rows(
      `select id, food_group::text, shelf_life_class::text from public.canonical_ingredients where name = 'red onion'`,
    );
    expect(made).toEqual([
      { id: result.ingredient_id, food_group: 'vegetable', shelf_life_class: 'perishable' },
    ]);
    expect(await lineState(ids.line2)).toEqual([
      { canonical_ingredient_id: result.ingredient_id, needs_review: false },
    ]);
    expect((await corrections()).map((c) => c.kind)).toEqual(['new_ingredient']);
  });

  it.each([
    ['an existing name', 'onion'],
    ['an existing alias', 'scallion'],
  ])('matches %s and records matched_ingredient', async (_label, name) => {
    await db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'scallion')`,
      [ids.onion],
    );
    const { rows: out } = await create(actors.admin, ids.line2, { name }, null);
    expect(out[0]!.result).toEqual({
      ingredient_id: ids.onion,
      name: 'onion',
      created: false,
      alias: 'none',
      also_matched: 0,
    });
    expect((await corrections()).map((c) => c.kind)).toEqual(['matched_ingredient']);
    expect(await rows('select name from public.canonical_ingredients order by name')).toEqual([
      { name: 'onion' },
      { name: 'tomato' },
    ]);
  });

  it('keeps no new ingredient when the record step fails', async () => {
    await expect(
      create(
        actors.admin,
        ids.line2,
        { name: 'shallot' },
        'onoin',
        context({ parser_version: '' }),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    expect(await rows(`select 1 from public.canonical_ingredients where name = 'shallot'`)).toEqual(
      [],
    );
    expect(await lineState(ids.line2)).toEqual([
      { canonical_ingredient_id: null, needs_review: true },
    ]);
    expect(await corrections()).toEqual([]);
    expect(await aliases()).toEqual([]);
  });

  it('keeps no new ingredient when the line is missing', async () => {
    await expect(
      create(actors.admin, ids.missing, { name: 'shallot' }, null),
    ).rejects.toMatchObject({ code: NO_DATA_FOUND });
    expect(await rows(`select 1 from public.canonical_ingredients where name = 'shallot'`)).toEqual(
      [],
    );
  });

  it.each([
    ['no name', {}],
    ['a blank name', { name: '   ' }],
    ['a name over 100 characters', { name: 'a'.repeat(101) }],
    ['a name that is not text', { name: 3 }],
  ])('refuses %s', async (_label, ingredient) => {
    await expect(create(actors.admin, ids.line2, ingredient, null)).rejects.toMatchObject({
      code: INVALID_PARAMETER,
    });
  });

  it.each(['groceries', 'outsider'] as const)('as %s creates nothing', async (name) => {
    await expect(create(actors[name], ids.line2, { name: 'shallot' }, null)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
    expect(await rows(`select 1 from public.canonical_ingredients where name = 'shallot'`)).toEqual(
      [],
    );
  });

  it.each(['anon', 'service'] as const)('as %s is denied', async (name) => {
    await expect(create(actors[name], ids.line2, { name: 'shallot' }, null)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

// ---------------------------------------------------------------------
// match_ingredient_line: other lines with the same wording (issue #128)
// ---------------------------------------------------------------------

describe('match_ingredient_line with the same wording elsewhere', () => {
  const salt = '20000000-0000-4000-8000-000000000003';
  const otherRecipe = '10000000-0000-4000-8000-000000000003';
  const chosen = '50000000-0000-4000-8000-000000000010';
  const other = '50000000-0000-4000-8000-000000000011';

  interface LineSpec {
    item?: string | null;
    flagOnlyUnmatched?: boolean;
    canonical?: string | null;
    needsReview?: boolean;
    fixed?: boolean;
  }

  async function addLine(id: string, recipe: string, position: number, spec: LineSpec = {}) {
    await db.query(
      `insert into public.recipe_ingredients
         (id, recipe_id, position, original_text, item, flag_only_unmatched,
          canonical_ingredient_id, needs_review, fixed_at)
       values ($1, $2, $3, '1 tsp Kosher Salt', $4, $5, $6, $7,
               case when $8 then now() end)`,
      [
        id,
        recipe,
        position,
        spec.item === undefined ? 'kosher salt' : spec.item,
        spec.flagOnlyUnmatched ?? true,
        spec.canonical ?? null,
        spec.needsReview ?? true,
        spec.fixed ?? false,
      ],
    );
  }

  const state = (id: string) =>
    rows<{ canonical_ingredient_id: string | null; needs_review: boolean; fixed: boolean }>(
      `select canonical_ingredient_id, needs_review, fixed_at is not null as fixed
       from public.recipe_ingredients where id = $1`,
      [id],
    );

  beforeEach(async () => {
    await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'salt')`, [
      salt,
    ]);
    await db.query(`insert into public.recipes (id, title) values ($1, 'Other recipe')`, [
      otherRecipe,
    ]);
    await addLine(chosen, ids.recipe, 10);
  });

  it.each(['admin', 'editor'] as const)(
    'as %s matches the same item in other recipes and counts them',
    async (name) => {
      await addLine(other, otherRecipe, 0);
      await addLine('50000000-0000-4000-8000-000000000012', ids.privateRecipe, 5);
      const { rows: out } = await match(actors[name], chosen, salt, 'kosher salt');
      expect(out[0]?.result).toEqual({ alias: 'added', also_matched: 2 });
      expect(await state(chosen)).toEqual([
        { canonical_ingredient_id: salt, needs_review: false, fixed: true },
      ]);
      // Matched by the system, not a person: no fixed_at and no record.
      for (const id of [other, '50000000-0000-4000-8000-000000000012']) {
        expect(await state(id)).toEqual([
          { canonical_ingredient_id: salt, needs_review: false, fixed: false },
        ]);
      }
      expect(await corrections()).toHaveLength(1);
    },
  );

  // [label, the other line, expected ingredient, expected flag, counted]
  it.each<[string, LineSpec | 'reported', string | null, boolean, number]>([
    ['the only flag reason is the missing match', {}, salt, false, 1],
    ['a second flag reason', { flagOnlyUnmatched: false }, salt, true, 1],
    ['a report as its latest correction', 'reported', salt, true, 1],
    ['a different item', { item: 'sea salt' }, null, true, 0],
    ['no stored item (saved before the column)', { item: null }, null, true, 0],
    ['another ingredient already', { canonical: ids.onion }, ids.onion, true, 0],
    ['a person fixed it', { fixed: true, needsReview: false }, null, false, 0],
  ])('a line with %s', async (_label, spec, canonical, needsReview, counted) => {
    await addLine(other, otherRecipe, 0, spec === 'reported' ? {} : spec);
    if (spec === 'reported') {
      await queryAs(
        db,
        actors.editor,
        `select public.record_line_correction($1, 'reported_wrong', '{}'::jsonb, null, '4', '{}')`,
        [other],
      );
    }
    const { rows: out } = await match(actors.editor, chosen, salt, 'kosher salt');
    expect(out[0]?.result).toEqual({ alias: 'added', also_matched: counted });
    expect(await state(other)).toEqual([
      {
        canonical_ingredient_id: canonical,
        needs_review: needsReview,
        fixed: spec !== 'reported' && spec.fixed === true,
      },
    ]);
  });

  it.each([
    ['kept', 'salt', 1],
    ['taken', 'onion', 0],
  ] as const)('with the wording %s, matches %i other lines', async (result, owner, counted) => {
    await db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias)
       select id, 'kosher salt' from public.canonical_ingredients where name = $1`,
      [owner],
    );
    await addLine(other, otherRecipe, 0);
    const { rows: out } = await match(actors.editor, chosen, salt, 'kosher salt');
    expect(out[0]?.result).toEqual({ alias: result, also_matched: counted });
    expect((await state(other))[0]?.canonical_ingredient_id).toBe(counted ? salt : null);
  });

  it('with no wording, matches no other line', async () => {
    await db.query(`update public.recipe_ingredients set item = 'salt' where id = $1`, [chosen]);
    await addLine(other, otherRecipe, 0, { item: 'salt' });
    const { rows: out } = await match(actors.editor, chosen, salt, null);
    expect(out[0]?.result).toEqual({ alias: 'none', also_matched: 0 });
    expect((await state(other))[0]?.canonical_ingredient_id).toBeNull();
  });

  it.each(['groceries', 'outsider'] as const)('as %s changes no line', async (name) => {
    await addLine(other, otherRecipe, 0);
    await expect(match(actors[name], chosen, salt, 'kosher salt')).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
    for (const id of [chosen, other]) {
      expect(await state(id)).toEqual([
        { canonical_ingredient_id: null, needs_review: true, fixed: false },
      ]);
    }
  });

  it('leaves a line that row-level security hides from the caller', async () => {
    // Today every admin and editor sees every line, so no real policy hides
    // one. A test-only restrictive policy shows the update runs under RLS.
    await addLine(other, otherRecipe, 0);
    await addLine('50000000-0000-4000-8000-000000000012', ids.privateRecipe, 5);
    await db.query(
      `create policy test_hide_other on public.recipe_ingredients as restrictive
       for all to authenticated using (recipe_id <> '${otherRecipe}')`,
    );
    try {
      const { rows: out } = await match(actors.editor, chosen, salt, 'kosher salt');
      expect(out[0]?.result).toEqual({ alias: 'added', also_matched: 1 });
    } finally {
      await db.query(`drop policy test_hide_other on public.recipe_ingredients`);
    }
    expect(await state(other)).toEqual([
      { canonical_ingredient_id: null, needs_review: true, fixed: false },
    ]);
  });

  it('create_ingredient_for_line passes the count on', async () => {
    await addLine(other, otherRecipe, 0);
    const { rows: out } = await create(actors.editor, chosen, { name: 'Salt' }, 'kosher salt');
    expect(out[0]!.result).toEqual({
      ingredient_id: salt,
      name: 'salt',
      created: false,
      alias: 'added',
      also_matched: 1,
    });
    expect(await state(other)).toEqual([
      { canonical_ingredient_id: salt, needs_review: false, fixed: false },
    ]);
  });

  it('matches a line that a later save gave its item', async () => {
    await addLine(other, otherRecipe, 0, { item: null, flagOnlyUnmatched: false });
    await queryAs(db, actors.editor, `select public.save_recipe($1::jsonb, $2::jsonb)`, [
      JSON.stringify({ id: otherRecipe, title: 'Other recipe' }),
      JSON.stringify([
        {
          original_text: '1 tsp Kosher Salt',
          quantity: 1,
          unit: 'tsp',
          needs_review: true,
          item: ' Kosher   Salt ',
          flag_only_unmatched: true,
        },
      ]),
    ]);
    const saved = await rows<{ id: string; item: string; flag_only_unmatched: boolean }>(
      `select id, item, flag_only_unmatched from public.recipe_ingredients where recipe_id = $1`,
      [otherRecipe],
    );
    expect(saved).toEqual([
      { id: expect.any(String), item: 'kosher salt', flag_only_unmatched: true },
    ]);
    const { rows: out } = await match(actors.editor, chosen, salt, 'kosher salt');
    expect(out[0]?.result).toEqual({ alias: 'added', also_matched: 1 });
    expect(await state(saved[0]!.id)).toEqual([
      { canonical_ingredient_id: salt, needs_review: false, fixed: false },
    ]);
  });

  it.each(['match_ingredient_line', 'create_ingredient_for_line'])(
    '%s keeps running as the caller with an empty search path and its grants',
    async (name) => {
      const [fn] = await rows<{ definer: boolean; config: string[]; acl: string; comment: string }>(
        `select prosecdef as definer, proconfig as config, proacl::text as acl,
                obj_description(oid, 'pg_proc') as comment
         from pg_proc where proname = $1`,
        [name],
      );
      expect(fn).toMatchObject({ definer: false, config: ['search_path=""'] });
      expect(fn!.acl).toContain('authenticated=X');
      expect(fn!.acl).not.toMatch(/(^|[{,])=X|anon=|service_role=/);
      expect(fn!.comment).toContain('also_matched');
    },
  );
});

// ---------------------------------------------------------------------
// match_ingredient_line: the wording is the ingredient's name (issue #174)
// ---------------------------------------------------------------------

describe('match_ingredient_line when the wording is a name', () => {
  const salt = '20000000-0000-4000-8000-000000000003';
  const otherRecipe = '10000000-0000-4000-8000-000000000003';
  const chosen = '50000000-0000-4000-8000-000000000020';
  const others = ['50000000-0000-4000-8000-000000000021', '50000000-0000-4000-8000-000000000022'];

  async function addLine(id: string, recipe: string, position: number, item: string) {
    await db.query(
      `insert into public.recipe_ingredients
         (id, recipe_id, position, original_text, item, flag_only_unmatched, needs_review)
       values ($1, $2, $3, '1 tsp ' || $4, $4, true, true)`,
      [id, recipe, position, item],
    );
  }

  const state = (id: string) =>
    rows<{ canonical_ingredient_id: string | null; needs_review: boolean; fixed: boolean }>(
      `select canonical_ingredient_id, needs_review, fixed_at is not null as fixed
       from public.recipe_ingredients where id = $1`,
      [id],
    );
  const wordings = () =>
    rows<{ item: string; lines: number }>(
      `select item, lines from public.unmatched_wordings order by item`,
    );

  async function addWording(item: string) {
    await db.query(`insert into public.recipes (id, title) values ($1, 'Other recipe')`, [
      otherRecipe,
    ]);
    await addLine(chosen, ids.recipe, 10, item);
    await addLine(others[0]!, otherRecipe, 0, item);
    await addLine(others[1]!, ids.privateRecipe, 5, item);
  }

  // [label, how the line is matched]
  it.each<[string, (lineId: string) => Promise<{ alias: unknown; also_matched: unknown }>]>([
    [
      '"New ingredient" with the name left as the wording',
      async (lineId) =>
        (await create(actors.editor, lineId, { name: 'Sumac' }, 'sumac')).rows[0]!.result as {
          alias: unknown;
          also_matched: unknown;
        },
    ],
    [
      '"Match to ingredient" to the ingredient named as the wording',
      async (lineId) => {
        await db.query(`insert into public.canonical_ingredients (name) values ('sumac')`);
        const [found] = await rows<{ id: string }>(
          `select id from public.canonical_ingredients where name = 'sumac'`,
        );
        return (await match(actors.editor, lineId, found!.id, ' Sumac ')).rows[0]!.result;
      },
    ],
  ])('%s matches every line with it', async (_label, act) => {
    await addWording('sumac');
    expect(await wordings()).toEqual([{ item: 'sumac', lines: 3 }]);
    const result = await act(chosen);
    expect(result).toMatchObject({ alias: 'none', also_matched: 2 });
    const [found] = await rows<{ id: string }>(
      `select id from public.canonical_ingredients where name = 'sumac'`,
    );
    const sumac = found!.id;
    expect(await state(chosen)).toEqual([
      { canonical_ingredient_id: sumac, needs_review: false, fixed: true },
    ]);
    for (const id of others) {
      expect(await state(id)).toEqual([
        { canonical_ingredient_id: sumac, needs_review: false, fixed: false },
      ]);
    }
    // No alias for the name itself, one record, and the wording is gone.
    expect(await aliases()).toEqual([]);
    expect(await corrections()).toHaveLength(1);
    expect(await wordings()).toEqual([]);
  });

  // [label, alias already on the chosen ingredient, expected alias result]
  it.each([
    ['added as an alias', false, 'added'],
    ['already an alias', true, 'kept'],
  ] as const)(
    'a wording that names another ingredient, %s, matches only the chosen line',
    async (_label, existing, expected) => {
      await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'salt')`, [
        salt,
      ]);
      if (existing) {
        await db.query(
          `insert into public.ingredient_aliases (canonical_ingredient_id, alias)
           values ($1, 'onion')`,
          [salt],
        );
      }
      await addWording('onion');
      const { rows: out } = await match(actors.editor, chosen, salt, 'onion');
      expect(out[0]?.result).toEqual({ alias: expected, also_matched: 0 });
      expect((await state(chosen))[0]?.canonical_ingredient_id).toBe(salt);
      for (const id of others) {
        expect(await state(id)).toEqual([
          { canonical_ingredient_id: null, needs_review: true, fixed: false },
        ]);
      }
      expect(await wordings()).toEqual([{ item: 'onion', lines: 2 }]);
    },
  );

  it('matches the rest to the ingredient whose name is the wording', async () => {
    await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'salt')`, [
      salt,
    ]);
    await addWording('onion');
    const { rows: out } = await match(actors.editor, chosen, ids.onion, 'onion');
    expect(out[0]?.result).toEqual({ alias: 'none', also_matched: 2 });
    for (const id of others) {
      expect((await state(id))[0]?.canonical_ingredient_id).toBe(ids.onion);
    }
  });
});

// ---------------------------------------------------------------------
// save_recipe_recording_edits
// ---------------------------------------------------------------------

const recipeJson = (id: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ id, title: 'Open recipe', ...over });
const lines = (...texts: string[]) => JSON.stringify(texts.map((t) => ({ original_text: t })));
const edit = (lineId: string, text: string, over: Record<string, unknown> = {}) => ({
  line_id: lineId,
  original_text: text,
  ...context(),
  ...over,
});

const saveWithEdits = (actor: Actor, recipe: string, ingredients: string, edits: unknown) =>
  queryAs<{ id: string }>(
    db,
    actor,
    'select public.save_recipe_recording_edits($1::jsonb, $2::jsonb, $3::jsonb) as id',
    [recipe, ingredients, JSON.stringify(edits)],
  );

describe('save_recipe_recording_edits', () => {
  it.each(['admin', 'editor'] as const)(
    'as %s saves and leaves a line_edited record for an edited line',
    async (name) => {
      const { rows: out } = await saveWithEdits(
        actors[name],
        recipeJson(ids.recipe),
        lines('2 tomatoes', '1 onoin'),
        [edit(ids.line, '2 tomatos')],
      );
      expect(out[0]?.id).toBe(ids.recipe);
      expect(
        await rows(
          'select original_text from public.recipe_ingredients where recipe_id = $1 order by position',
          [ids.recipe],
        ),
      ).toEqual([{ original_text: '2 tomatoes' }, { original_text: '1 onoin' }]);
      expect(await corrections()).toEqual([
        {
          kind: 'line_edited',
          original_text: '2 tomatos',
          recipe_id: ids.recipe,
          corrected: null,
          flag_reasons: ['unmatched-item'],
          exportable: true,
        },
      ]);
      // The old line is gone, so the record no longer names it.
      expect(await rows('select recipe_ingredient_id from public.parse_corrections')).toEqual([
        { recipe_ingredient_id: null },
      ]);
    },
  );

  it('shows the record in the export view like any other kind', async () => {
    await saveWithEdits(actors.admin, recipeJson(ids.recipe), lines('2 tomatoes'), [
      edit(ids.line, '2 tomatos'),
    ]);
    expect(await rows('select kind::text, original_text from public.fixture_export_lines')).toEqual(
      [{ kind: 'line_edited', original_text: '2 tomatos' }],
    );
  });

  it.each([
    ['a private recipe', ids.privateRecipe, ids.privateLine, '3 secret herbs', {}, false],
    [
      'a recipe made private in the same save',
      ids.recipe,
      ids.line,
      '2 tomatos',
      { exclude_from_fixtures: true },
      false,
    ],
    [
      'a recipe made shareable in the same save',
      ids.privateRecipe,
      ids.privateLine,
      '3 secret herbs',
      { exclude_from_fixtures: false },
      true,
    ],
  ])('respects the privacy switch for %s', async (_l, recipe, line, text, over, exportable) => {
    await saveWithEdits(actors.admin, recipeJson(recipe, over), lines('something else'), [
      edit(line, text),
    ]);
    expect(await rows('select exportable from public.parse_corrections')).toEqual([{ exportable }]);
  });

  it.each([
    ['the text is still there', edit(ids.line, '2 tomatos'), lines('2 tomatos', 'x')],
    ['the line has other text now', edit(ids.line, '2 tomatoz'), lines('y')],
    ['the line belongs to another recipe', edit(ids.privateLine, '3 secret herbs'), lines('y')],
    ['the line is gone', edit(ids.missing, 'gone'), lines('y')],
  ])('skips an edit when %s, and still saves', async (_label, e, ingredients) => {
    const { rows: out } = await saveWithEdits(actors.admin, recipeJson(ids.recipe), ingredients, [
      e,
    ]);
    expect(out[0]?.id).toBe(ids.recipe);
    expect(await corrections()).toEqual([]);
  });

  it('saves a new recipe when there are no edits', async () => {
    const { rows: out } = await saveWithEdits(
      actors.editor,
      JSON.stringify({ title: 'New' }),
      lines('1 egg'),
      [],
    );
    expect(out[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rolls back the record when the save fails', async () => {
    await expect(
      saveWithEdits(actors.admin, recipeJson(ids.recipe, { title: '' }), lines('2 tomatoes'), [
        edit(ids.line, '2 tomatos'),
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    expect(await corrections()).toEqual([]);
    expect(
      await rows('select original_text from public.recipe_ingredients where id = $1', [ids.line]),
    ).toEqual([{ original_text: '2 tomatos' }]);
  });

  it('rolls back the save when a record fails', async () => {
    await expect(
      saveWithEdits(actors.admin, recipeJson(ids.recipe), lines('2 tomatoes'), [
        edit(ids.line, '2 tomatos', { parser_version: ' ' }),
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    expect(
      await rows('select original_text from public.recipe_ingredients where id = $1', [ids.line]),
    ).toEqual([{ original_text: '2 tomatos' }]);
  });

  it.each([
    ['edits that are not an array', recipeJson(ids.recipe), {}],
    ['an edit with no line id', recipeJson(ids.recipe), [{ original_text: 'x', ...context() }]],
    [
      'an edit with no parsed reading',
      recipeJson(ids.recipe),
      [edit(ids.line, 'x', { parsed: 1 })],
    ],
    ['edits for a recipe with no id', JSON.stringify({ title: 'New' }), [edit(ids.line, 'x')]],
    [
      'too many edits',
      recipeJson(ids.recipe),
      Array.from({ length: 501 }, () => edit(ids.line, 'x')),
    ],
  ])('refuses %s', async (_label, recipe, edits) => {
    await expect(saveWithEdits(actors.admin, recipe, lines('y'), edits)).rejects.toMatchObject({
      code: INVALID_PARAMETER,
    });
  });

  it.each(['groceries', 'outsider'] as const)('as %s records nothing', async (name) => {
    await expect(
      saveWithEdits(actors[name], recipeJson(ids.recipe), lines('y'), [
        edit(ids.line, '2 tomatos'),
      ]),
    ).rejects.toMatchObject({ code: NO_DATA_FOUND });
    expect(await corrections()).toEqual([]);
  });

  it.each(['anon', 'service'] as const)('as %s is denied', async (name) => {
    await expect(
      saveWithEdits(actors[name], recipeJson(ids.recipe), lines('y'), []),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});

// ---------------------------------------------------------------------
// Privileges
// ---------------------------------------------------------------------

describe('privileges of the new functions', () => {
  it.each([
    'public.correction_context_reasons(jsonb)',
    'public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb)',
    'public.create_ingredient_for_line(uuid, jsonb, text, jsonb)',
    'public.save_recipe_recording_edits(jsonb, jsonb, jsonb)',
  ])('%s runs as the caller, with a fixed search path, for authenticated only', async (fn) => {
    const [row] = await rows<{ prosecdef: boolean; proconfig: string[] }>(
      `select prosecdef, proconfig from pg_proc where oid = $1::regprocedure`,
      [fn],
    );
    expect(row).toEqual({ prosecdef: false, proconfig: ['search_path=""'] });
    const roles = await rows<{ role: string; can: boolean }>(
      `select r as role, has_function_privilege(r, $1::regprocedure, 'execute') as can
       from unnest(array['anon', 'authenticated', 'service_role', 'fixture_export']) as r
       order by r`,
      [fn],
    );
    expect(roles).toEqual([
      { role: 'anon', can: false },
      { role: 'authenticated', can: true },
      { role: 'fixture_export', can: false },
      { role: 'service_role', can: false },
    ]);
  });

  it('leaves parse_corrections append-only for the API roles', async () => {
    const privileges = await rows(
      `select r as role,
              has_table_privilege(r, 'public.parse_corrections', 'update') as can_update,
              has_table_privilege(r, 'public.parse_corrections', 'truncate') as can_truncate,
              has_table_privilege(r, 'public.parse_corrections', 'delete') as can_delete
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(privileges).toEqual([
      { role: 'anon', can_update: false, can_truncate: false, can_delete: false },
      { role: 'authenticated', can_update: false, can_truncate: false, can_delete: false },
      { role: 'service_role', can_update: false, can_truncate: false, can_delete: false },
    ]);
    const policies = await rows<{ cmd: string }>(
      `select cmd from pg_policies where tablename = 'parse_corrections' order by cmd`,
    );
    expect(policies.map((p) => p.cmd)).toEqual(['INSERT', 'SELECT', 'SELECT']);
  });
});

describe('the fixture_export role after this migration', () => {
  // A full snapshot of what the export login can reach. If it changes, the
  // export's privacy rules in docs/corrections-export.md change too.
  it('has exactly the grants it had before', async () => {
    const tables = await rows(
      `select table_schema || '.' || table_name as object, privilege_type as privilege
       from information_schema.role_table_grants
       where grantee = 'fixture_export' order by 1, 2`,
    );
    expect(tables).toEqual([{ object: 'public.fixture_export_lines', privilege: 'SELECT' }]);

    const columns = await rows<{ column_name: string }>(
      `select column_name from information_schema.column_privileges
       where grantee = 'fixture_export' and table_schema = 'public'
         and table_name = 'parse_corrections' and privilege_type = 'SELECT'
       order by 1`,
    );
    expect(columns.map((c) => c.column_name)).toEqual([
      'corrected',
      'created_on',
      'exportable',
      'flag_reasons',
      'kind',
      'original_text',
      'parsed',
      'parser_version',
    ]);

    const functions = await rows(
      `select p.oid::regprocedure::text as name
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and has_function_privilege('fixture_export', p.oid, 'execute')`,
    );
    expect(functions).toEqual([]);

    const policies = await rows(
      `select tablename, cmd from pg_policies where 'fixture_export' = any(roles) order by 1`,
    );
    expect(policies).toEqual([{ tablename: 'parse_corrections', cmd: 'SELECT' }]);
  });
});

// ---------------------------------------------------------------------
// Reopening a resolved attention item (issue #69). No schema change: the
// existing update grant and policies already allow it.
// ---------------------------------------------------------------------

describe('reopening a resolved attention item', () => {
  const itemId = '60000000-0000-4000-8000-000000000001';
  const reopen = (actor: Actor) =>
    queryAs(
      db,
      actor,
      `update public.attention_items set resolved_at = null, resolved_by = null
       where id = $1 and resolved_at is not null returning id`,
      [itemId],
    );

  beforeEach(async () => {
    await db.exec('truncate public.attention_items');
    await db.query(
      `insert into public.attention_items (id, kind, summary, resolved_at, resolved_by)
       values ($1, 'other', 'Look at this.', now(), $2)`,
      [itemId, ids.admin],
    );
  });

  it.each(['admin', 'editor'] as const)('works for %s', async (name) => {
    expect((await reopen(actors[name])).rows).toHaveLength(1);
    expect(
      await rows('select resolved_at, resolved_by from public.attention_items where id = $1', [
        itemId,
      ]),
    ).toEqual([{ resolved_at: null, resolved_by: null }]);
  });

  it.each(['groceries', 'outsider'] as const)('changes nothing for %s', async (name) => {
    expect((await reopen(actors[name])).rows).toHaveLength(0);
    expect(
      await rows('select resolved_at is not null as resolved from public.attention_items'),
    ).toEqual([{ resolved: true }]);
  });

  it('is denied to anon', async () => {
    await expect(reopen(actors.anon)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});
