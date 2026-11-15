import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const INVALID_TEXT_REPRESENTATION = '22P02';
const NO_DATA_FOUND = 'P0002';
const INVALID_PARAMETER = '22023';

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
} satisfies Record<string, Actor>;
type ActorName = keyof typeof actors;
const entries = Object.keys(actors) as ActorName[];
const allowed: ActorName[] = ['admin', 'editor'];
const hidden: ActorName[] = ['groceries', 'outsider'];

type Outcome =
  | { readonly status: 'ok'; readonly rows: number }
  | {
      readonly status: 'error';
      readonly code: string;
      readonly message: string;
      readonly constraint?: string;
    };

function toError(error: unknown): Outcome {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const e = error as { code: string; message: string; constraint?: string };
    return { status: 'error', code: e.code, message: e.message, constraint: e.constraint };
  }
  throw error;
}

function rowCount(sql: string, result: { rows: unknown[]; affectedRows?: number }): number {
  return /^\s*select/i.test(sql) ? result.rows.length : (result.affectedRows ?? 0);
}

/** Run a statement as an actor and capture success or failure. */
async function attempt(actor: Actor, sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await queryAs(db, actor, sql, params);
    return { status: 'ok', rows: rowCount(sql, result) };
  } catch (error) {
    return toError(error);
  }
}

/** Run a statement as the table owner, which skips RLS. */
async function attemptAsOwner(sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await db.query(sql, params);
    return { status: 'ok', rows: rowCount(sql, result) };
  } catch (error) {
    return toError(error);
  }
}

const ok = (rows: number) => ({ status: 'ok', rows });
const fails = (code: string, constraint?: string) => ({
  status: 'error',
  code,
  ...(constraint ? { constraint } : {}),
});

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
    `insert into public.recipe_ingredients (id, recipe_id, position, original_text, needs_review, quantity, unit, canonical_ingredient_id)
     values ($1, $4, 0, '2 tomatos or onions', true, 2, null, null),
            ($2, $4, 1, '1 onion', false, 1, null, $6),
            ($3, $5, 0, '3 secret herbs', true, null, null, null)`,
    [ids.line, ids.line2, ids.privateLine, ids.recipe, ids.privateRecipe, ids.onion],
  );
});

afterAll(async () => {
  await db.close();
});

async function scalar<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ v: T }>(sql, params);
  return rows[0]!.v;
}
const count = (table: string, where = 'true') =>
  scalar<number>(`select count(*)::int as v from ${table} where ${where}`);

const PARSED = { quantity: 2, unit: null, item: 'tomatos or onions', flagReasons: ['alternative'] };

/** Add a correction as the owner. The trigger fills in the line's own facts. */
async function seedCorrection(
  lineId: string,
  kind = 'confirmed_right',
  corrected: unknown = { quantity: 2 },
): Promise<void> {
  await db.query(
    `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind)
     values ($1, '2', $2::jsonb, $3::jsonb, $4::public.correction_kind)`,
    [
      lineId,
      JSON.stringify(PARSED),
      kind === 'reported_wrong' ? null : JSON.stringify(corrected),
      kind,
    ],
  );
}

const correction = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ parsed: PARSED, parser_version: '2', flag_reasons: ['alternative'], ...over });

const fix = (actor: Actor, lineId: string, reading: unknown, corr: string = correction()) =>
  attempt(actor, 'select public.fix_ingredient_line($1, $2::jsonb, $3::jsonb)', [
    lineId,
    JSON.stringify(reading),
    corr,
  ]);

const record = (
  actor: Actor,
  lineId: string,
  kind: string,
  corrected: unknown = null,
  reasons: string[] = ['alternative'],
) =>
  attempt(
    actor,
    `select public.record_line_correction($1, $2::public.correction_kind, $3::jsonb, $4::jsonb, '2', $5::text[])`,
    [
      lineId,
      kind,
      JSON.stringify(PARSED),
      corrected === null ? null : JSON.stringify(corrected),
      reasons,
    ],
  );

// ---------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------

describe('correction_kind', () => {
  it('has the documented values', async () => {
    const labels = await scalar<string[]>(
      `select array_agg(enumlabel::text order by enumsortorder) as v
       from pg_enum where enumtypid = 'public.correction_kind'::regtype`,
    );
    expect(labels).toEqual([
      'confirmed_right',
      'fixed_reading',
      'matched_ingredient',
      'new_ingredient',
      'reported_wrong',
      'line_edited',
    ]);
  });

  it('rejects an unknown kind', async () => {
    expect(await record(actors.admin, ids.line, 'nope')).toMatchObject(
      fails(INVALID_TEXT_REPRESENTATION),
    );
  });
});

describe('parse_corrections shape', () => {
  it('has the specified indexes', async () => {
    const defs = (
      await db.query<{ indexdef: string }>(
        `select indexdef from pg_indexes where schemaname = 'public' and tablename = 'parse_corrections'`,
      )
    ).rows.map((r) => r.indexdef);
    expect(defs.some((d) => d.includes('USING btree (created_at)'))).toBe(true);
    expect(defs.some((d) => d.includes('USING btree (kind)'))).toBe(true);
  });

  it('applies defaults and copies the line facts', async () => {
    await seedCorrection(ids.line);
    const row = (
      await db.query(
        `select recipe_id, recipe_ingredient_id, original_text, flag_reasons, exportable, created_by
         from public.parse_corrections`,
      )
    ).rows[0];
    expect(row).toEqual({
      recipe_id: ids.recipe,
      recipe_ingredient_id: ids.line,
      original_text: '2 tomatos or onions',
      flag_reasons: [],
      exportable: true,
      created_by: null,
    });
  });

  it.each([
    [
      'a blank original text',
      `update public.parse_corrections set original_text = '  '`,
      'parse_corrections_original_text_not_blank',
    ],
    [
      'an original text over 300 characters',
      `update public.parse_corrections set original_text = repeat('a', 301)`,
      'parse_corrections_original_text_length',
    ],
    [
      'a blank parser version',
      `update public.parse_corrections set parser_version = ' '`,
      'parse_corrections_parser_version_not_blank',
    ],
    [
      'a parser version over 40 characters',
      `update public.parse_corrections set parser_version = repeat('1', 41)`,
      'parse_corrections_parser_version_length',
    ],
    [
      'parsed that is not an object',
      `update public.parse_corrections set parsed = '[]'::jsonb`,
      'parse_corrections_parsed_object',
    ],
    [
      'parsed over 4000 characters',
      `update public.parse_corrections set parsed = jsonb_build_object('a', repeat('x', 4001))`,
      'parse_corrections_parsed_size',
    ],
    [
      'corrected that is not an object',
      `update public.parse_corrections set corrected = '"x"'::jsonb`,
      'parse_corrections_corrected_object',
    ],
    [
      'corrected over 4000 characters',
      `update public.parse_corrections set corrected = jsonb_build_object('a', repeat('x', 4001))`,
      'parse_corrections_corrected_size',
    ],
    [
      'a missing corrected reading on a fix',
      `update public.parse_corrections set corrected = null`,
      'parse_corrections_corrected_by_kind',
    ],
    [
      'more than 20 flag reasons',
      `update public.parse_corrections set flag_reasons = array_fill('x'::text, array[21])`,
      'parse_corrections_flag_reasons_size',
    ],
  ])('rejects %s', async (_name, sql, constraint) => {
    await seedCorrection(ids.line);
    expect(await attemptAsOwner(sql)).toMatchObject(fails(CHECK_VIOLATION, constraint));
  });

  it('rejects a corrected reading on reported_wrong, and allows none on line_edited', async () => {
    await seedCorrection(ids.line, 'reported_wrong');
    expect(
      await attemptAsOwner(`update public.parse_corrections set corrected = '{}'::jsonb`),
    ).toMatchObject(fails(CHECK_VIOLATION, 'parse_corrections_corrected_by_kind'));
    expect(
      await attemptAsOwner(`update public.parse_corrections set kind = 'line_edited'`),
    ).toEqual(ok(1));
  });

  it('cuts a long original text to 300 characters', async () => {
    await db.query(
      `update public.recipe_ingredients set original_text = repeat('a', 400) where id = $1`,
      [ids.line],
    );
    await seedCorrection(ids.line);
    expect(
      await scalar<number>('select char_length(original_text) as v from public.parse_corrections'),
    ).toBe(300);
  });

  it('refuses a correction with no line, or with a line that does not exist', async () => {
    for (const line of [null, ids.missing]) {
      expect(
        await attemptAsOwner(
          `insert into public.parse_corrections (recipe_ingredient_id, original_text, parser_version, parsed, corrected, kind)
           values ($1, 'forged text', '2', '{}', '{}', 'fixed_reading')`,
          [line],
        ),
      ).toMatchObject(fails(NO_DATA_FOUND));
    }
  });

  it('keeps the record, with its text, when the line is replaced', async () => {
    await seedCorrection(ids.line);
    await db.query('delete from public.recipe_ingredients where id = $1', [ids.line]);
    expect(
      (
        await db.query(
          'select recipe_ingredient_id, original_text, recipe_id from public.parse_corrections',
        )
      ).rows,
    ).toEqual([
      { recipe_ingredient_id: null, original_text: '2 tomatos or onions', recipe_id: ids.recipe },
    ]);
  });

  it('keeps the record when the recipe is deleted, and keeps exportable', async () => {
    await seedCorrection(ids.line);
    await seedCorrection(ids.privateLine);
    await db.query('delete from public.recipes');
    const { rows } = await db.query(
      'select recipe_id, recipe_ingredient_id, exportable from public.parse_corrections order by original_text',
    );
    expect(rows).toEqual([
      { recipe_id: null, recipe_ingredient_id: null, exportable: true },
      { recipe_id: null, recipe_ingredient_id: null, exportable: false },
    ]);
  });

  it('keeps the record, with no author, when a user is deleted', async () => {
    const author = await createAuthUser(db);
    await seedCorrection(ids.line);
    await db.query('update public.parse_corrections set created_by = $1', [author]);
    await db.query('delete from auth.users where id = $1', [author]);
    expect(
      await scalar<string | null>('select created_by::text as v from public.parse_corrections'),
    ).toBeNull();
    expect(await count('public.parse_corrections')).toBe(1);
  });
});

// ---------------------------------------------------------------------
// Table access
// ---------------------------------------------------------------------

describe('parse_corrections access', () => {
  const insertSql = `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind)
                     values ('${ids.line}', '2', '{}', '{}', 'fixed_reading')`;

  it.each(entries)('select as %s', async (name) => {
    await seedCorrection(ids.line);
    const result = await attempt(actors[name], 'select * from public.parse_corrections');
    if (allowed.includes(name)) expect(result).toEqual(ok(1));
    else if (hidden.includes(name)) expect(result).toEqual(ok(0));
    else expect(result).toMatchObject(fails(INSUFFICIENT_PRIVILEGE));
  });

  it.each(entries)('insert as %s', async (name) => {
    const result = await attempt(actors[name], insertSql);
    if (allowed.includes(name)) expect(result).toEqual(ok(1));
    else expect(result).toMatchObject(fails(INSUFFICIENT_PRIVILEGE));
  });

  it.each(entries)('update and delete as %s are refused', async (name) => {
    await seedCorrection(ids.line);
    for (const sql of [
      `update public.parse_corrections set parser_version = '9'`,
      'delete from public.parse_corrections',
    ]) {
      expect(await attempt(actors[name], sql)).toMatchObject(fails(INSUFFICIENT_PRIVILEGE));
    }
    expect(await count('public.parse_corrections', `parser_version = '2'`)).toBe(1);
  });

  it.each(entries)('%s cannot truncate', async (name) => {
    expect(await attempt(actors[name], 'truncate public.parse_corrections')).toMatchObject(
      fails(INSUFFICIENT_PRIVILEGE),
    );
  });

  it('records the caller as created_by', async () => {
    await attempt(actors.editor, insertSql);
    expect(await scalar<string>('select created_by::text as v from public.parse_corrections')).toBe(
      ids.editor,
    );
  });

  it.each([
    ['id', `'70000000-0000-4000-8000-000000000001'`],
    ['created_by', 'null'],
    ['created_at', 'now()'],
    ['exportable', 'true'],
    ['original_text', `'forged'`],
    ['recipe_id', `'${ids.privateRecipe}'`],
  ])('does not let a client write %s', async (column, value) => {
    expect(
      await attempt(
        actors.admin,
        `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind, ${column})
         values ('${ids.line}', '2', '{}', '{}', 'fixed_reading', ${value})`,
      ),
    ).toMatchObject(fails(INSUFFICIENT_PRIVILEGE));
  });

  it('forces original_text, recipe_id, and exportable from the line, even for a direct insert', async () => {
    await attempt(actors.admin, insertSql);
    const row = (
      await db.query('select original_text, recipe_id, exportable from public.parse_corrections')
    ).rows[0];
    expect(row).toEqual({
      original_text: '2 tomatos or onions',
      recipe_id: ids.recipe,
      exportable: true,
    });
  });

  it('refuses a direct insert for a line that does not exist', async () => {
    expect(await attempt(actors.admin, insertSql.replace(ids.line, ids.missing))).toMatchObject(
      fails(NO_DATA_FOUND),
    );
  });

  describe('service_role', () => {
    it('can read, add, and delete, but not update or truncate', async () => {
      expect(await attempt(service, insertSql)).toEqual(ok(1));
      expect(await attempt(service, 'select * from public.parse_corrections')).toEqual(ok(1));
      expect(
        await attempt(service, `update public.parse_corrections set parser_version = '9'`),
      ).toMatchObject(fails(INSUFFICIENT_PRIVILEGE));
      expect(await attempt(service, 'truncate public.parse_corrections')).toMatchObject(
        fails(INSUFFICIENT_PRIVILEGE),
      );
      expect(await attempt(service, 'delete from public.parse_corrections')).toEqual(ok(1));
    });
  });
});

// ---------------------------------------------------------------------
// fix_ingredient_line
// ---------------------------------------------------------------------

describe('fix_ingredient_line', () => {
  const lineRow = async (id = ids.line) =>
    (
      await db.query(
        `select quantity::float8 as quantity, quantity_max::float8 as quantity_max, unit, note,
                canonical_ingredient_id, needs_review from public.recipe_ingredients where id = $1`,
        [id],
      )
    ).rows[0];

  it.each(entries)('access as %s', async (name) => {
    const result = await fix(actors[name], ids.line, { quantity: 3 });
    if (allowed.includes(name)) expect(result.status).toBe('ok');
    else if (hidden.includes(name)) expect(result).toMatchObject(fails(NO_DATA_FOUND));
    else expect(result).toMatchObject(fails(INSUFFICIENT_PRIVILEGE));
    expect(await count('public.parse_corrections')).toBe(allowed.includes(name) ? 1 : 0);
  });

  it('is refused for service_role', async () => {
    expect(await fix(service, ids.line, { quantity: 3 })).toMatchObject(
      fails(INSUFFICIENT_PRIVILEGE),
    );
  });

  it('updates the fields, clears the flag, and records one correction with the line text', async () => {
    const result = await fix(actors.editor, ids.line, {
      quantity: 2,
      quantity_max: 3,
      unit: 'cup',
      note: 'chopped',
      canonical_ingredient_id: ids.tomato,
    });
    expect(result.status).toBe('ok');
    expect(await lineRow()).toEqual({
      quantity: 2,
      quantity_max: 3,
      unit: 'cup',
      note: 'chopped',
      canonical_ingredient_id: ids.tomato,
      needs_review: false,
    });
    const rows = (await db.query('select * from public.parse_corrections')).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'fixed_reading',
      original_text: '2 tomatos or onions',
      recipe_id: ids.recipe,
      recipe_ingredient_id: ids.line,
      parser_version: '2',
      parsed: PARSED,
      flag_reasons: ['alternative'],
      created_by: ids.editor,
      exportable: true,
      corrected: {
        quantity: 2,
        quantityMax: 3,
        unit: 'cup',
        note: 'chopped',
        ingredient: 'tomato',
      },
    });
  });

  it('changes only the keys present, and clears a key set to null', async () => {
    await db.query(
      `update public.recipe_ingredients set unit = 'cup', note = 'old', quantity_max = 4 where id = $1`,
      [ids.line],
    );
    await fix(actors.admin, ids.line, { note: null });
    expect(await lineRow()).toMatchObject({
      quantity: 2,
      quantity_max: 4,
      unit: 'cup',
      note: null,
    });
  });

  it('takes the original text from the line, not from the client', async () => {
    await fix(
      actors.admin,
      ids.line,
      { quantity: 3 },
      correction({ original_text: 'forged', recipe_id: ids.privateRecipe, exportable: false }),
    );
    expect(
      (await db.query('select original_text, recipe_id, exportable from public.parse_corrections'))
        .rows,
    ).toEqual([{ original_text: '2 tomatos or onions', recipe_id: ids.recipe, exportable: true }]);
  });

  it('builds the corrected reading itself and ignores a client-supplied one', async () => {
    await fix(
      actors.admin,
      ids.line,
      { quantity: 3 },
      correction({ corrected: { ingredient: 'forged' } }),
    );
    expect(
      await scalar<unknown>('select corrected as v from public.parse_corrections'),
    ).toMatchObject({ quantity: 3, ingredient: null });
  });

  it.each([
    ['quantity as text', { quantity: '3' }],
    ['quantity as a boolean', { quantity: true }],
    ['quantity_max as an array', { quantity_max: [] }],
    ['unit as a number', { unit: 3 }],
    ['note as an object', { note: {} }],
    ['canonical_ingredient_id as a number', { canonical_ingredient_id: 3 }],
    ['a unit over 40 characters', { unit: 'x'.repeat(41) }],
    ['a note over 300 characters', { note: 'x'.repeat(301) }],
  ])('rejects %s and changes nothing', async (_name, reading) => {
    expect(await fix(actors.admin, ids.line, reading)).toMatchObject(fails(INVALID_PARAMETER));
    expect(await lineRow()).toMatchObject({ quantity: 2, needs_review: true });
    expect(await count('public.parse_corrections')).toBe(0);
  });

  it.each([
    ['a reading that is not an object', '[]', correction()],
    ['a correction that is not an object', '{}', '[]'],
    ['a correction with no parsed object', '{}', JSON.stringify({ parser_version: '2' })],
    ['a correction with no parser version', '{}', JSON.stringify({ parsed: PARSED })],
    ['flag reasons that are not text', '{}', correction({ flag_reasons: [1] })],
    ['flag reasons that are not an array', '{}', correction({ flag_reasons: 'x' })],
  ])('rejects %s', async (_name, reading, corr) => {
    expect(
      await attempt(actors.admin, 'select public.fix_ingredient_line($1, $2::jsonb, $3::jsonb)', [
        ids.line,
        reading,
        corr,
      ]),
    ).toMatchObject(fails(INVALID_PARAMETER));
    expect(await count('public.parse_corrections')).toBe(0);
  });

  it.each([
    ['a zero quantity', { quantity: 0 }, 'recipe_ingredients_quantity_positive'],
    ['a negative quantity', { quantity: -1 }, 'recipe_ingredients_quantity_positive'],
    [
      'an upper quantity below the lower',
      { quantity: 3, quantity_max: 2 },
      'recipe_ingredients_quantity_max_gte_quantity',
    ],
  ])('rejects %s, and nothing is recorded or changed', async (_name, reading, constraint) => {
    expect(await fix(actors.admin, ids.line, reading)).toMatchObject(
      fails(CHECK_VIOLATION, constraint),
    );
    expect(await lineRow()).toMatchObject({ quantity: 2, quantity_max: null, needs_review: true });
    expect(await count('public.parse_corrections')).toBe(0);
  });

  it('rejects an ingredient that does not exist, and nothing is recorded', async () => {
    expect(
      await fix(actors.admin, ids.line, { canonical_ingredient_id: ids.missing }),
    ).toMatchObject(fails('23503'));
    expect(await count('public.parse_corrections')).toBe(0);
  });

  it('raises on a missing line', async () => {
    expect(await fix(actors.admin, ids.missing, { quantity: 1 })).toMatchObject(
      fails(NO_DATA_FOUND),
    );
    expect(await count('public.parse_corrections')).toBe(0);
  });

  it('rolls the line back if recording fails', async () => {
    // A parser version over 40 characters breaks a table constraint after the update.
    expect(
      await fix(
        actors.admin,
        ids.line,
        { quantity: 3 },
        correction({ parser_version: 'v'.repeat(41) }),
      ),
    ).toMatchObject(fails(CHECK_VIOLATION, 'parse_corrections_parser_version_length'));
    expect(await lineRow()).toMatchObject({ quantity: 2, needs_review: true });
  });

  it('marks a correction of a private recipe as not exportable', async () => {
    await fix(actors.admin, ids.privateLine, { quantity: 3 });
    expect(await scalar<boolean>('select exportable as v from public.parse_corrections')).toBe(
      false,
    );
  });
});

// ---------------------------------------------------------------------
// record_line_correction
// ---------------------------------------------------------------------

describe('record_line_correction', () => {
  it.each(entries)('access as %s', async (name) => {
    const result = await record(actors[name], ids.line, 'confirmed_right');
    if (allowed.includes(name)) expect(result.status).toBe('ok');
    else if (hidden.includes(name)) expect(result).toMatchObject(fails(NO_DATA_FOUND));
    else expect(result).toMatchObject(fails(INSUFFICIENT_PRIVILEGE));
  });

  it('is refused for service_role', async () => {
    expect(await record(service, ids.line, 'confirmed_right')).toMatchObject(
      fails(INSUFFICIENT_PRIVILEGE),
    );
  });

  it('confirmed_right records the stored reading and clears the flag', async () => {
    await record(actors.editor, ids.line, 'confirmed_right');
    const row = (await db.query('select * from public.parse_corrections')).rows[0];
    expect(row).toMatchObject({
      kind: 'confirmed_right',
      original_text: '2 tomatos or onions',
      corrected: { quantity: 2, quantityMax: null, unit: null, note: null, ingredient: null },
      flag_reasons: ['alternative'],
    });
    expect(
      await scalar<boolean>(
        'select needs_review as v from public.recipe_ingredients where id = $1',
        [ids.line],
      ),
    ).toBe(false);
  });

  it.each(['matched_ingredient', 'new_ingredient'])(
    '%s records the ingredient name, not its id',
    async (kind) => {
      await db.query(
        'update public.recipe_ingredients set canonical_ingredient_id = $2 where id = $1',
        [ids.line, ids.tomato],
      );
      await record(actors.admin, ids.line, kind);
      const corrected = await scalar<Record<string, unknown>>(
        'select corrected as v from public.parse_corrections',
      );
      expect(corrected.ingredient).toBe('tomato');
      expect(JSON.stringify(corrected)).not.toContain(ids.tomato);
      expect(await scalar<string>('select kind::text as v from public.parse_corrections')).toBe(
        kind,
      );
    },
  );

  it('fixed_reading and line_edited are accepted too', async () => {
    expect((await record(actors.admin, ids.line, 'fixed_reading')).status).toBe('ok');
    expect((await record(actors.admin, ids.line, 'line_edited')).status).toBe('ok');
    expect(
      await scalar<unknown>(
        `select corrected as v from public.parse_corrections where kind = 'line_edited'`,
      ),
    ).toBeNull();
  });

  it('reported_wrong sets the flag and records no corrected reading, even if one is passed', async () => {
    const result = await record(actors.editor, ids.line2, 'reported_wrong', { quantity: 9 }, []);
    expect(result.status).toBe('ok');
    expect(
      await scalar<boolean>(
        'select needs_review as v from public.recipe_ingredients where id = $1',
        [ids.line2],
      ),
    ).toBe(true);
    const row = (
      await db.query('select corrected, flag_reasons, original_text from public.parse_corrections')
    ).rows[0];
    expect(row).toEqual({ corrected: null, flag_reasons: [], original_text: '1 onion' });
  });

  it('does not change the flag for the other kinds', async () => {
    await record(actors.admin, ids.line, 'fixed_reading');
    expect(
      await scalar<boolean>(
        'select needs_review as v from public.recipe_ingredients where id = $1',
        [ids.line],
      ),
    ).toBe(true);
  });

  it('rejects bad input', async () => {
    expect(
      await attempt(
        actors.admin,
        `select public.record_line_correction($1, null, '{}'::jsonb, null, '2', '{}')`,
        [ids.line],
      ),
    ).toMatchObject(fails(INVALID_PARAMETER));
    expect(
      await attempt(
        actors.admin,
        `select public.record_line_correction($1, 'confirmed_right', '[]'::jsonb, null, '2', '{}')`,
        [ids.line],
      ),
    ).toMatchObject(fails(INVALID_PARAMETER));
    expect(
      await attempt(
        actors.admin,
        `select public.record_line_correction($1, 'confirmed_right', '{}'::jsonb, '3'::jsonb, '2', '{}')`,
        [ids.line],
      ),
    ).toMatchObject(fails(INVALID_PARAMETER));
    expect(await record(actors.admin, ids.missing, 'confirmed_right')).toMatchObject(
      fails(NO_DATA_FOUND),
    );
    expect(await count('public.parse_corrections')).toBe(0);
  });

  it('treats a null reason list as empty', async () => {
    await attempt(
      actors.admin,
      `select public.record_line_correction($1, 'reported_wrong', '{}'::jsonb, null, '2', null)`,
      [ids.line2],
    );
    expect(
      await scalar<string[]>('select flag_reasons as v from public.parse_corrections'),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------
// Privacy: exclude_from_fixtures, exportable, and the view
// ---------------------------------------------------------------------

describe('privacy switch', () => {
  const exportable = () =>
    scalar<boolean[]>(
      `select array_agg(exportable order by original_text) as v from public.parse_corrections`,
    );
  const viewCount = () => count('public.fixture_export_lines');

  it('defaults to off, and a new correction copies the switch', async () => {
    expect(
      await scalar<boolean>('select exclude_from_fixtures as v from public.recipes where id = $1', [
        ids.recipe,
      ]),
    ).toBe(false);
    await seedCorrection(ids.line);
    await seedCorrection(ids.privateLine);
    expect(await exportable()).toEqual([true, false]);
    expect(await viewCount()).toBe(1);
  });

  it('turning it on hides existing and future corrections, and turning it off shows them again', async () => {
    await seedCorrection(ids.line);
    await seedCorrection(ids.line2);
    expect(await viewCount()).toBe(2);

    await queryAs(
      db,
      actors.editor,
      'update public.recipes set exclude_from_fixtures = true where id = $1',
      [ids.recipe],
    );
    expect(await viewCount()).toBe(0);
    await record(actors.editor, ids.line, 'reported_wrong');
    expect(await viewCount()).toBe(0);
    expect(await count('public.parse_corrections')).toBe(3);

    await queryAs(
      db,
      actors.editor,
      'update public.recipes set exclude_from_fixtures = false where id = $1',
      [ids.recipe],
    );
    expect(await viewCount()).toBe(3);
  });

  it('only touches the corrections of that recipe', async () => {
    await seedCorrection(ids.line);
    await seedCorrection(ids.privateLine);
    await db.query('update public.recipes set exclude_from_fixtures = true where id = $1', [
      ids.recipe,
    ]);
    expect(await exportable()).toEqual([false, false]);
    await db.query('update public.recipes set exclude_from_fixtures = false where id = $1', [
      ids.privateRecipe,
    ]);
    expect(await exportable()).toEqual([false, true]);
  });

  it('keeps the stored value when the recipe is deleted', async () => {
    await seedCorrection(ids.line);
    await seedCorrection(ids.privateLine);
    await db.query('delete from public.recipes');
    expect(await exportable()).toEqual([true, false]);
    expect(await viewCount()).toBe(1);
  });

  it('is not changed by other recipe updates', async () => {
    await seedCorrection(ids.privateLine);
    await db.query(`update public.recipes set title = 'Renamed'`);
    expect(await exportable()).toEqual([false]);
  });
});

describe('fixture_export_lines', () => {
  beforeEach(async () => {
    await seedCorrection(ids.line);
  });

  it('has only the documented columns, with no id, person, recipe, or title', async () => {
    const { rows } = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'fixture_export_lines' order by ordinal_position`,
    );
    expect(rows.map((r) => r.column_name)).toEqual([
      'original_text',
      'parsed',
      'corrected',
      'kind',
      'parser_version',
      'flag_reasons',
      'created_on',
    ]);
  });

  it('gives a date with no time', async () => {
    const row = (
      await db.query<{ created_on: unknown; kind: string }>(
        'select created_on, kind from public.fixture_export_lines',
      )
    ).rows[0]!;
    expect(row.kind).toBe('confirmed_right');
    expect(
      await scalar<string>(
        'select pg_typeof(created_on)::text as v from public.fixture_export_lines',
      ),
    ).toBe('date');
  });

  it.each(entries)('is denied to %s', async (name) => {
    expect(await attempt(actors[name], 'select * from public.fixture_export_lines')).toMatchObject(
      fails(INSUFFICIENT_PRIVILEGE),
    );
  });

  it('is denied to service_role', async () => {
    expect(await attempt(service, 'select * from public.fixture_export_lines')).toMatchObject(
      fails(INSUFFICIENT_PRIVILEGE),
    );
  });

  it('cannot be written by any API role', async () => {
    for (const actor of [actors.admin, service, anon]) {
      expect(await attempt(actor, 'delete from public.fixture_export_lines')).toMatchObject({
        status: 'error',
      });
    }
  });

  it('runs with the reader rights (security_invoker)', async () => {
    const options = await scalar<string[]>(
      `select reloptions as v from pg_class where oid = 'public.fixture_export_lines'::regclass`,
    );
    expect(options).toContain('security_invoker=true');
  });
});

// ---------------------------------------------------------------------
// save_recipe and the switch
// ---------------------------------------------------------------------

describe('save_recipe and exclude_from_fixtures', () => {
  const save = async (recipe: Record<string, unknown>, actor: Actor = actors.editor) =>
    (
      await queryAs<{ id: string }>(
        db,
        actor,
        'select public.save_recipe($1::jsonb, $2::jsonb) as id',
        [JSON.stringify(recipe), '[]'],
      )
    ).rows[0]!.id;
  const flag = (id: string) =>
    scalar<boolean>('select exclude_from_fixtures as v from public.recipes where id = $1', [id]);

  it('is false on insert when the key is absent, and true when given', async () => {
    expect(await flag(await save({ title: 'A' }))).toBe(false);
    expect(await flag(await save({ title: 'B', exclude_from_fixtures: true }))).toBe(true);
  });

  it('sets the flag on update', async () => {
    await save({ id: ids.recipe, title: 'A', exclude_from_fixtures: true });
    expect(await flag(ids.recipe)).toBe(true);
    await save({ id: ids.recipe, title: 'A', exclude_from_fixtures: false });
    expect(await flag(ids.recipe)).toBe(false);
  });

  it('leaves the flag alone when the key is absent on update', async () => {
    await save({ id: ids.privateRecipe, title: 'Still private' });
    expect(await flag(ids.privateRecipe)).toBe(true);
    await save({ id: ids.recipe, title: 'Still open' });
    expect(await flag(ids.recipe)).toBe(false);
  });

  it('hides existing corrections when saved on, even though the lines are replaced', async () => {
    await seedCorrection(ids.line);
    await save({ id: ids.recipe, title: 'A', exclude_from_fixtures: true });
    expect(await count('public.fixture_export_lines')).toBe(0);
    expect(await count('public.parse_corrections', 'recipe_ingredient_id is null')).toBe(1);
    await save({ id: ids.recipe, title: 'A', exclude_from_fixtures: false });
    expect(await count('public.fixture_export_lines')).toBe(1);
  });

  it('rejects a flag that is not a boolean', async () => {
    await expect(save({ title: 'A', exclude_from_fixtures: 'maybe' })).rejects.toMatchObject({
      code: INVALID_TEXT_REPRESENTATION,
    });
  });
});
