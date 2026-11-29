import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const INVALID_TEXT_REPRESENTATION = '22P02';
const NO_DATA_FOUND = 'P0002';
const INVALID_PARAMETER = '22023';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  recipe: '10000000-0000-4000-8000-000000000001',
  canonical: '20000000-0000-4000-8000-000000000001',
  otherCanonical: '20000000-0000-4000-8000-000000000002',
  flaggedLine: '50000000-0000-4000-8000-000000000001',
  flaggedLine2: '50000000-0000-4000-8000-000000000002',
  cleanLine: '50000000-0000-4000-8000-000000000003',
  item: '60000000-0000-4000-8000-000000000001',
  missing: '99999999-0000-4000-8000-000000000001',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

type ActorName = keyof typeof actors;
type Access = 'rows' | 'none' | 'denied';

const access: Record<ActorName, Access> = {
  admin: 'rows',
  editor: 'rows',
  outsider: 'none',
  anon: 'denied',
};

type Outcome =
  | { readonly status: 'ok'; readonly rows: number }
  | {
      readonly status: 'error';
      readonly code: string;
      readonly message: string;
      readonly constraint?: string;
    };

function isDbError(
  error: unknown,
): error is { code: string; message: string; constraint?: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}

function toError(error: unknown): Outcome {
  if (isDbError(error)) {
    return {
      status: 'error',
      code: error.code,
      message: error.message,
      constraint: error.constraint,
    };
  }
  throw error;
}

/** Run a statement as an actor and capture success or failure. */
async function attempt(
  actor: Actor,
  sql: string,
  params: unknown[] = [],
  measure: 'affected' | 'count' = 'affected',
): Promise<Outcome> {
  try {
    const result = await queryAs<{ n: number }>(db, actor, sql, params);
    const rows = measure === 'count' ? result.rows[0]!.n : (result.affectedRows ?? 0);
    return { status: 'ok', rows };
  } catch (error) {
    return toError(error);
  }
}

/** Run a statement as the table owner, which skips RLS, and capture the outcome. */
async function attemptAsOwner(sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await db.query(sql, params);
    return { status: 'ok', rows: result.affectedRows ?? 0 };
  } catch (error) {
    return toError(error);
  }
}

const ok = (rows: number) => ({ status: 'ok', rows });
const denied = { status: 'error', code: INSUFFICIENT_PRIVILEGE };
const violates = (code: string, constraint?: string) => ({
  status: 'error',
  code,
  ...(constraint ? { constraint } : {}),
});

let db: PGlite;

// Booting PGlite and applying migrations takes a couple of seconds, so build
// one database per file and reset the rows between tests.
beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.outsider]) {
    await createAuthUser(db, id);
  }
}, 60_000);

// Runs as the owner (postgres), which bypasses RLS.
beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.recipes, public.canonical_ingredients,
      public.attention_items cascade;
  `);
  await db.query(
    `insert into public.members (user_id, role) values
       ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(
    `insert into public.recipes (id, title, steps) values ($1, 'Fixture recipe', '{Beat.}')`,
    [ids.recipe],
  );
  await db.query(
    `insert into public.canonical_ingredients (id, name) values ($1, 'tomato'), ($2, 'onion')`,
    [ids.canonical, ids.otherCanonical],
  );
  // Two flagged lines and one clean line, all in one recipe.
  await db.query(
    `insert into public.recipe_ingredients (id, recipe_id, position, original_text, needs_review)
     values ($1, $4, 0, 'tomatos or onions', true),
            ($2, $4, 1, 'a few sprigs thyme', true),
            ($3, $4, 2, '1 onion', false)`,
    [ids.flaggedLine, ids.flaggedLine2, ids.cleanLine, ids.recipe],
  );
  await db.query(
    `insert into public.attention_items (id, kind, summary, detail, recipe_id)
     values ($1, 'import_failed', 'Fixture item', '{"link": "https://example.test/a"}', $2)`,
    [ids.item, ids.recipe],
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

// ---------------------------------------------------------------------
// attention_items: shape and constraints
// ---------------------------------------------------------------------

describe('attention_kind', () => {
  it('has the documented values', async () => {
    const labels = await scalar<string[]>(
      `select array_agg(enumlabel::text order by enumsortorder) as v
       from pg_enum where enumtypid = 'public.attention_kind'::regtype`,
    );
    expect(labels).toEqual([
      'import_failed',
      'recipe_incomplete',
      'grocery_unmapped',
      'other',
      'import_again',
    ]);
  });

  it('rejects an unknown kind', async () => {
    await expect(
      db.query(`insert into public.attention_items (kind, summary) values ('nope', 'x')`),
    ).rejects.toMatchObject({ code: INVALID_TEXT_REPRESENTATION });
  });
});

describe('attention_items constraints', () => {
  it('applies defaults: open, empty detail, no recipe', async () => {
    await db.exec(`insert into public.attention_items (kind, summary) values ('other', 'plain')`);
    const row = (
      await db.query(
        `select detail, recipe_id, resolved_at, resolved_by, created_by
         from public.attention_items where summary = 'plain'`,
      )
    ).rows[0];
    expect(row).toEqual({
      detail: {},
      recipe_id: null,
      resolved_at: null,
      resolved_by: null,
      created_by: null,
    });
  });

  it.each([
    ['an empty summary', `''`],
    ['a blank summary', `'   '`],
    ['a summary over 300 characters', `repeat('a', 301)`],
  ])('rejects %s', async (_name, expression) => {
    const result = await attemptAsOwner(
      `insert into public.attention_items (kind, summary) values ('other', ${expression})`,
    );
    expect(result).toMatchObject({ status: 'error', code: CHECK_VIOLATION });
  });

  it('names the summary constraints', async () => {
    expect(
      await attemptAsOwner(
        `insert into public.attention_items (kind, summary) values ('other', '')`,
      ),
    ).toMatchObject(violates(CHECK_VIOLATION, 'attention_items_summary_not_blank'));
    expect(
      await attemptAsOwner(
        `insert into public.attention_items (kind, summary) values ('other', repeat('a', 301))`,
      ),
    ).toMatchObject(violates(CHECK_VIOLATION, 'attention_items_summary_length'));
  });

  it('accepts a summary of exactly 300 characters', async () => {
    expect(
      await attemptAsOwner(
        `insert into public.attention_items (kind, summary) values ('other', repeat('a', 300))`,
      ),
    ).toEqual(ok(1));
  });

  it.each([['[]'], ['"text"'], ['3'], ['null']])(
    'rejects detail %s that is not an object',
    async (json) => {
      const result = await attemptAsOwner(
        `insert into public.attention_items (kind, summary, detail) values ('other', 'x', $1::jsonb)`,
        [json],
      );
      // A JSON null is a jsonb value, not an SQL null, so the check sees it.
      expect(result).toMatchObject(violates(CHECK_VIOLATION, 'attention_items_detail_object'));
    },
  );

  it('accepts a nested detail object', async () => {
    expect(
      await attemptAsOwner(
        `insert into public.attention_items (kind, summary, detail)
         values ('other', 'x', '{"a": {"b": [1, 2]}, "link": "https://example.test"}')`,
      ),
    ).toEqual(ok(1));
  });

  it('rejects resolved_by without resolved_at', async () => {
    expect(
      await attemptAsOwner(`update public.attention_items set resolved_by = $1`, [ids.admin]),
    ).toMatchObject(violates(CHECK_VIOLATION, 'attention_items_resolved_by_needs_resolved_at'));
  });

  it('accepts resolved_at alone, as after the resolving user is deleted', async () => {
    expect(await attemptAsOwner(`update public.attention_items set resolved_at = now()`)).toEqual(
      ok(1),
    );
  });

  it('rejects a recipe that does not exist', async () => {
    expect(
      await attemptAsOwner(
        `insert into public.attention_items (kind, summary, recipe_id) values ('other', 'x', $1)`,
        [ids.missing],
      ),
    ).toMatchObject(violates(FOREIGN_KEY_VIOLATION, 'attention_items_recipe_id_fkey'));
  });

  it('is deleted with its recipe', async () => {
    await db.query('delete from public.recipes where id = $1', [ids.recipe]);
    expect(await count('public.attention_items')).toBe(0);
  });

  it('keeps the item but clears the user columns when a user is deleted', async () => {
    const author = await createAuthUser(db);
    await db.query(
      `update public.attention_items
       set created_by = $1, resolved_at = now(), resolved_by = $1 where id = $2`,
      [author, ids.item],
    );
    await db.query('delete from auth.users where id = $1', [author]);
    const { rows } = await db.query(
      `select created_by, resolved_by, resolved_at is not null as resolved
       from public.attention_items where id = $1`,
      [ids.item],
    );
    expect(rows).toEqual([{ created_by: null, resolved_by: null, resolved: true }]);
  });

  it('has an index on open items', async () => {
    const defs = (
      await db.query<{ indexdef: string }>(
        `select indexdef from pg_indexes
         where schemaname = 'public' and tablename = 'attention_items'`,
      )
    ).rows.map((r) => r.indexdef);
    expect(defs.some((d) => d.includes('(created_at DESC) WHERE (resolved_at IS NULL)'))).toBe(
      true,
    );
    expect(defs.some((d) => d.includes('USING btree (recipe_id)'))).toBe(true);
  });

  it('stamps updated_at on update', async () => {
    // Backdate the row with the trigger off, so the update must move it.
    await db.exec(`
      alter table public.attention_items disable trigger attention_items_set_updated_at;
      update public.attention_items set updated_at = now() - interval '1 day';
      alter table public.attention_items enable trigger attention_items_set_updated_at;
    `);
    expect(
      await attempt(actors.editor, `update public.attention_items set summary = 'changed'`),
    ).toEqual(ok(1));
    expect(
      await scalar<boolean>(
        `select updated_at > now() - interval '1 minute' as v from public.attention_items`,
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------
// attention_items: access by role
// ---------------------------------------------------------------------

describe('attention_items policies', () => {
  const entries = Object.entries(access) as [ActorName, Access][];

  it.each(entries)('%s has %s access to select', async (name, level) => {
    const result = await attempt(
      actors[name],
      'select count(*)::int as n from public.attention_items',
      [],
      'count',
    );
    if (level === 'rows') expect(result).toEqual(ok(1));
    else if (level === 'none') expect(result).toEqual(ok(0));
    else expect(result).toMatchObject(denied);
  });

  it.each(entries)('%s has %s access to insert', async (name, level) => {
    const result = await attempt(
      actors[name],
      `insert into public.attention_items (kind, summary, detail)
       values ('grocery_unmapped', 'New item', '{"text": "x"}')`,
    );
    if (level === 'rows') expect(result).toEqual(ok(1));
    else if (level === 'none') expect(result).toMatchObject(violates('42501'));
    else expect(result).toMatchObject(denied);
  });

  it.each(entries)('%s has %s access to update', async (name, level) => {
    const result = await attempt(
      actors[name],
      `update public.attention_items set resolved_at = now()`,
    );
    if (level === 'rows') expect(result).toEqual(ok(1));
    else if (level === 'none') expect(result).toEqual(ok(0));
    else expect(result).toMatchObject(denied);
  });

  it.each(entries)('%s has %s access to delete', async (name, level) => {
    const result = await attempt(actors[name], 'delete from public.attention_items');
    if (level === 'rows') expect(result).toEqual(ok(1));
    else if (level === 'none') expect(result).toEqual(ok(0));
    else expect(result).toMatchObject(denied);
  });

  it('leaves the table untouched after blocked writes', async () => {
    for (const name of ['outsider', 'anon'] as const) {
      await attempt(actors[name], `update public.attention_items set summary = 'hacked'`);
      await attempt(actors[name], 'delete from public.attention_items');
    }
    expect(await count('public.attention_items', `summary = 'Fixture item'`)).toBe(1);
  });

  it('lets admin and editor resolve an item and records who', async () => {
    for (const name of ['admin', 'editor'] as const) {
      await db.exec('update public.attention_items set resolved_at = null, resolved_by = null');
      const result = await attempt(
        actors[name],
        `update public.attention_items set resolved_at = now(), resolved_by = auth.uid()`,
      );
      expect(result).toEqual(ok(1));
      expect(
        await scalar<string>('select resolved_by::text as v from public.attention_items'),
      ).toBe(ids[name]);
    }
  });

  it('records the caller as created_by', async () => {
    await attempt(
      actors.editor,
      `insert into public.attention_items (kind, summary) values ('other', 'mine')`,
    );
    expect(
      await scalar<string>(
        `select created_by::text as v from public.attention_items where summary = 'mine'`,
      ),
    ).toBe(ids.editor);
  });

  it.each([
    ['id', `'70000000-0000-4000-8000-000000000001'`],
    ['created_by', 'null'],
    ['created_at', 'now()'],
    ['updated_at', 'now()'],
    ['resolved_at', 'now()'],
    ['resolved_by', 'null'],
  ])('does not let signed-in users insert %s', async (column, value) => {
    expect(
      await attempt(
        actors.admin,
        `insert into public.attention_items (kind, summary, ${column}) values ('other', 'x', ${value})`,
      ),
    ).toMatchObject(denied);
  });

  it.each([
    ['id', `'70000000-0000-4000-8000-000000000001'`],
    ['kind', `'other'`],
    ['created_by', 'null'],
    ['created_at', 'now()'],
    ['updated_at', 'now()'],
  ])('does not let signed-in users update %s', async (column, value) => {
    expect(
      await attempt(actors.admin, `update public.attention_items set ${column} = ${value}`),
    ).toMatchObject(denied);
  });

  describe('service_role', () => {
    it.each([
      'select count(*)::int as n from public.attention_items',
      `insert into public.attention_items (kind, summary) values ('import_failed', 'From a job')`,
      `update public.attention_items set summary = 'edited'`,
      'delete from public.attention_items',
    ])('is denied: %s', async (sql) => {
      expect(await attempt(service, sql)).toMatchObject(denied);
    });

    it('cannot truncate', async () => {
      expect(await attempt(service, 'truncate public.attention_items')).toMatchObject(denied);
    });
  });

  it('lets no API role truncate', async () => {
    for (const actor of [actors.admin, actors.editor]) {
      expect(await attempt(actor, 'truncate public.attention_items')).toMatchObject(denied);
    }
  });
});

// ---------------------------------------------------------------------
// attention_summary
// ---------------------------------------------------------------------

describe('attention_summary', () => {
  const sql = `select recipes_with_flagged_lines, flagged_lines, open_items
               from public.attention_summary`;

  it.each(['admin', 'editor'] as const)('shows the counts to %s', async (name) => {
    const { rows } = await queryAs(db, actors[name], sql);
    expect(rows).toEqual([{ recipes_with_flagged_lines: 1, flagged_lines: 2, open_items: 1 }]);
  });

  it.each(['outsider'] as const)(
    'shows one row of zeros to %s, because row-level security hides the data',
    async (name) => {
      const { rows } = await queryAs(db, actors[name], sql);
      expect(rows).toEqual([{ recipes_with_flagged_lines: 0, flagged_lines: 0, open_items: 0 }]);
    },
  );

  it('is denied to anon', async () => {
    expect(await attempt(anon, sql)).toMatchObject(denied);
  });

  it('is not readable by service_role', async () => {
    expect(await attempt(service, sql)).toMatchObject(denied);
  });

  it('cannot be written', async () => {
    // Postgres refuses with "not automatically updatable" before it checks
    // privileges, and the view grants only select. Either way, it is refused.
    expect(
      await attempt(actors.admin, 'update public.attention_summary set open_items = 0'),
    ).toMatchObject({ status: 'error' });
  });

  it('counts a recipe once however many lines are flagged', async () => {
    const other = '10000000-0000-4000-8000-000000000002';
    await db.query(
      `insert into public.recipes (id, title, steps) values ($1, 'Second', '{Beat.}')`,
      [other],
    );
    await db.query(
      `insert into public.recipe_ingredients (recipe_id, position, original_text, needs_review)
       values ($1, 0, 'x or y', true)`,
      [other],
    );
    const { rows } = await queryAs(db, actors.admin, sql);
    expect(rows).toEqual([{ recipes_with_flagged_lines: 2, flagged_lines: 3, open_items: 1 }]);
  });

  it('counts open items only', async () => {
    await db.exec(`update public.attention_items set resolved_at = now()`);
    await db.exec(
      `insert into public.attention_items (kind, summary) values ('other', 'a'), ('other', 'b')`,
    );
    const { rows } = await queryAs<{ open_items: number }>(db, actors.admin, sql);
    expect(rows[0]!.open_items).toBe(2);
  });

  it('drops to zero when every flag and item is cleared', async () => {
    await db.exec(`
      update public.recipe_ingredients set needs_review = false;
      update public.attention_items set resolved_at = now();
    `);
    const { rows } = await queryAs(db, actors.admin, sql);
    expect(rows).toEqual([{ recipes_with_flagged_lines: 0, flagged_lines: 0, open_items: 0 }]);
  });

  it('runs with the caller’s rights (security invoker)', async () => {
    const options = await scalar<string[] | null>(
      `select reloptions as v from pg_class where oid = 'public.attention_summary'::regclass`,
    );
    expect(options).toContain('security_invoker=true');
  });
});

// ---------------------------------------------------------------------
// New wordings apart from lines to fix (issue #129)
// ---------------------------------------------------------------------

describe('unmatched_wordings and lines_to_fix', () => {
  const second = '10000000-0000-4000-8000-000000000002';
  const third = '10000000-0000-4000-8000-000000000003';
  const lineIds = {
    sumacA: '51000000-0000-4000-8000-000000000001',
    sumacB: '51000000-0000-4000-8000-000000000002',
    sumacC: '51000000-0000-4000-8000-000000000003',
    zaatar: '51000000-0000-4000-8000-000000000004',
  };

  interface Line {
    id?: string;
    recipe?: string;
    text: string;
    item?: string | null;
    onlyUnmatched?: boolean;
    canonical?: string | null;
    fixedAt?: boolean;
    needsReview?: boolean;
  }

  async function addLines(lines: Line[]): Promise<void> {
    for (const [index, line] of lines.entries()) {
      await db.query(
        `insert into public.recipe_ingredients (
           id, recipe_id, position, original_text, item, flag_only_unmatched,
           canonical_ingredient_id, fixed_at, needs_review)
         values (coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7,
                 case when $8 then now() end, $9)`,
        [
          line.id ?? null,
          line.recipe ?? second,
          10 + index,
          line.text,
          line.item === undefined ? line.text : line.item,
          line.onlyUnmatched ?? true,
          line.canonical ?? null,
          line.fixedAt ?? false,
          line.needsReview ?? true,
        ],
      );
    }
  }

  async function report(lineId: string): Promise<void> {
    await db.query(
      `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind)
       values ($1, '2', '{"item": "x"}'::jsonb, null, 'reported_wrong')`,
      [lineId],
    );
  }

  const wordings = async (actor: Actor = actors.admin) =>
    (
      await queryAs<{ item: string; lines: number; recipes: number }>(
        db,
        actor,
        'select item, lines, recipes from public.unmatched_wordings order by item',
      )
    ).rows;

  const toFix = async (actor: Actor = actors.admin) =>
    (
      await queryAs<{ original_text: string }>(
        db,
        actor,
        'select original_text from public.lines_to_fix order by original_text',
      )
    ).rows.map((row) => row.original_text);

  const summary = async (actor: Actor = actors.admin) =>
    (
      await queryAs<{
        recipes_with_flagged_lines: number;
        flagged_lines: number;
        open_items: number;
        unmatched_wordings: number;
        recipes_with_lines_to_fix: number;
        recipes_missing_parts: number;
        recipes_needing_check: number;
      }>(db, actor, 'select * from public.attention_summary')
    ).rows[0]!;

  beforeEach(async () => {
    await db.query(
      `insert into public.recipes (id, title, steps)
       values ($1, 'Second', '{Beat.}'), ($2, 'Third', '{Beat.}')`,
      [second, third],
    );
  });

  it('lists each wording once, with its lines and recipes', async () => {
    await addLines([
      { id: lineIds.sumacA, text: 'sumac' },
      { id: lineIds.sumacB, text: 'sumac' },
      { id: lineIds.sumacC, recipe: third, text: 'sumac' },
      { id: lineIds.zaatar, text: 'zaatar' },
    ]);
    expect(await wordings()).toEqual([
      { item: 'sumac', lines: 3, recipes: 2 },
      { item: 'zaatar', lines: 1, recipes: 1 },
    ]);
    // The fixture's two lines have another reason, so they stay to fix.
    expect(await toFix()).toEqual(['a few sprigs thyme', 'tomatos or onions']);
  });

  it.each<[string, Line]>([
    ['it has another reason too', { text: 'sumac or salt', item: 'sumac', onlyUnmatched: false }],
    ['it already has an ingredient', { text: 'sumac', canonical: ids.canonical }],
    ['it has no item', { text: '2 of them', item: null }],
    ['a person fixed it', { text: 'sumac', fixedAt: true }],
  ])('puts a flagged line in To fix, not New ingredients, when %s', async (_, line) => {
    await addLines([line]);
    expect(await wordings()).toEqual([]);
    expect(await toFix()).toContain(line.text);
  });

  it('leaves out a line that is not flagged', async () => {
    await addLines([{ text: 'sumac', needsReview: false }]);
    expect(await wordings()).toEqual([]);
    expect(await toFix()).not.toContain('sumac');
  });

  it('puts a reported-wrong unmatched line in To fix, not New ingredients', async () => {
    await addLines([
      { id: lineIds.sumacA, text: 'sumac' },
      { id: lineIds.sumacB, recipe: third, text: 'sumac' },
    ]);
    await report(lineIds.sumacB);
    expect(await wordings()).toEqual([{ item: 'sumac', lines: 1, recipes: 1 }]);
    expect(await toFix()).toContain('sumac');
    expect(await summary()).toMatchObject({
      recipes_with_flagged_lines: 3,
      flagged_lines: 3,
      unmatched_wordings: 1,
      recipes_with_lines_to_fix: 2,
    });
  });

  it('goes by the latest correction, so a line checked after a report is a new wording again', async () => {
    await addLines([{ id: lineIds.sumacA, text: 'sumac' }]);
    await report(lineIds.sumacA);
    await db.query(
      `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind, created_at)
       values ($1, '2', '{"item": "x"}'::jsonb, '{"item": "x"}'::jsonb, 'confirmed_right', now() + interval '1 minute')`,
      [lineIds.sumacA],
    );
    expect(await wordings()).toEqual([{ item: 'sumac', lines: 1, recipes: 1 }]);
  });

  it('puts every flagged line in exactly one of the two views', async () => {
    await addLines([
      { text: 'sumac' },
      { text: 'sumac or salt', item: 'sumac', onlyUnmatched: false },
      { text: 'zaatar' },
    ]);
    const flagged = await count('public.recipe_ingredients', 'needs_review');
    const wordingLines = (await wordings()).reduce((sum, row) => sum + row.lines, 0);
    expect((await toFix()).length + wordingLines).toBe(flagged);
  });

  it('counts a recipe with only new wordings in the badge, but not its lines', async () => {
    await addLines([
      { text: 'sumac' },
      { recipe: third, text: 'sumac' },
      { recipe: third, text: 'zaatar' },
    ]);
    // Only the fixture recipe has lines to fix. The other two recipes have
    // only new wordings, so they have the list marker and count as flagged.
    expect(await summary()).toEqual({
      recipes_with_flagged_lines: 3,
      flagged_lines: 2,
      open_items: 1,
      unmatched_wordings: 2,
      recipes_with_lines_to_fix: 1,
      recipes_missing_parts: 0,
      recipes_needing_check: 3,
    });
  });

  it('clears a wording with one match, when the wording is remembered', async () => {
    await addLines([
      { id: lineIds.sumacA, text: 'sumac' },
      { id: lineIds.sumacB, text: 'sumac' },
      { id: lineIds.sumacC, recipe: third, text: 'sumac' },
      { id: lineIds.zaatar, text: 'zaatar' },
    ]);
    const { rows } = await queryAs<{ line_id: string }>(
      db,
      actors.editor,
      `select line_id from public.unmatched_wordings where item = 'sumac'`,
    );
    await queryAs(
      db,
      actors.editor,
      `select public.match_ingredient_line($1, $2, 'sumac', 'matched_ingredient', $3::jsonb)`,
      [
        rows[0]!.line_id,
        ids.otherCanonical,
        JSON.stringify({
          parsed: { quantity: null, unit: null, item: 'sumac', flagReasons: ['unmatched-item'] },
          parser_version: '2',
          flag_reasons: ['unmatched-item'],
        }),
      ],
    );
    expect(await wordings()).toEqual([{ item: 'zaatar', lines: 1, recipes: 1 }]);
    expect(await summary()).toMatchObject({ unmatched_wordings: 1, flagged_lines: 2 });
  });

  it.each(['outsider'] as const)('shows %s no rows', async (name) => {
    await addLines([{ text: 'sumac' }]);
    expect(await wordings(actors[name])).toEqual([]);
    expect(await toFix(actors[name])).toEqual([]);
    expect(await summary(actors[name])).toEqual({
      recipes_with_flagged_lines: 0,
      flagged_lines: 0,
      open_items: 0,
      unmatched_wordings: 0,
      recipes_with_lines_to_fix: 0,
      recipes_missing_parts: 0,
      recipes_needing_check: 0,
    });
  });

  it.each(['public.unmatched_wordings', 'public.lines_to_fix'])(
    '%s is denied to anon and service_role',
    async (view) => {
      expect(await attempt(anon, `select * from ${view}`)).toMatchObject(denied);
      expect(await attempt(service, `select * from ${view}`)).toMatchObject(denied);
    },
  );

  it.each(['public.unmatched_wordings', 'public.lines_to_fix'])(
    '%s grants only select, and only to authenticated',
    async (view) => {
      const { rows } = await db.query<{ grantee: string; privilege_type: string }>(
        `select grantee, privilege_type from information_schema.role_table_grants
         where table_schema = 'public' and table_name = $1
           and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
         order by grantee, privilege_type`,
        [view.replace('public.', '')],
      );
      expect(rows).toEqual([{ grantee: 'authenticated', privilege_type: 'SELECT' }]);
    },
  );

  it.each(['public.unmatched_wordings', 'public.lines_to_fix', 'public.attention_summary'])(
    '%s runs with the caller’s rights (security invoker)',
    async (view) => {
      const options = await scalar<string[] | null>(
        `select reloptions as v from pg_class where oid = $1::regclass`,
        [view],
      );
      expect(options).toContain('security_invoker=true');
    },
  );
});

// ---------------------------------------------------------------------
// resolve_ingredient_line
// ---------------------------------------------------------------------

describe('resolve_ingredient_line', () => {
  const call = async (actor: Actor, lineId: string, canonicalId: string, alias?: string | null) => {
    try {
      await queryAs(db, actor, 'select public.resolve_ingredient_line($1, $2, $3)', [
        lineId,
        canonicalId,
        alias ?? null,
      ]);
      return { status: 'ok' } as const;
    } catch (error) {
      return toError(error);
    }
  };

  const line = async (id: string) =>
    (
      await db.query(
        `select canonical_ingredient_id, needs_review from public.recipe_ingredients where id = $1`,
        [id],
      )
    ).rows[0];

  const aliases = async () =>
    (
      await db.query<{ alias: string; canonical_ingredient_id: string }>(
        'select alias, canonical_ingredient_id from public.ingredient_aliases order by alias',
      )
    ).rows;

  it.each(['admin', 'editor'] as const)('lets %s fix a line', async (name) => {
    expect(await call(actors[name], ids.flaggedLine, ids.canonical)).toEqual({ status: 'ok' });
    expect(await line(ids.flaggedLine)).toEqual({
      canonical_ingredient_id: ids.canonical,
      needs_review: false,
    });
    expect(await aliases()).toEqual([]);
  });

  it('leaves other lines alone', async () => {
    await call(actors.admin, ids.flaggedLine, ids.canonical);
    expect(await line(ids.flaggedLine2)).toEqual({
      canonical_ingredient_id: null,
      needs_review: true,
    });
  });

  it('can rematch a line that already has an ingredient', async () => {
    await db.query(
      'update public.recipe_ingredients set canonical_ingredient_id = $1 where id = $2',
      [ids.canonical, ids.flaggedLine],
    );
    await call(actors.editor, ids.flaggedLine, ids.otherCanonical);
    expect(await line(ids.flaggedLine)).toMatchObject({
      canonical_ingredient_id: ids.otherCanonical,
    });
  });

  it('adds the alias trimmed and lowercase, once', async () => {
    expect(await call(actors.admin, ids.flaggedLine, ids.canonical, '  Tomatos ')).toEqual({
      status: 'ok',
    });
    expect(await aliases()).toEqual([{ alias: 'tomatos', canonical_ingredient_id: ids.canonical }]);

    // Fixing a second line with the same wording adds nothing more.
    expect(await call(actors.admin, ids.flaggedLine2, ids.canonical, 'tomatos')).toEqual({
      status: 'ok',
    });
    expect(await aliases()).toHaveLength(1);
    expect(await line(ids.flaggedLine2)).toMatchObject({ needs_review: false });
  });

  it('tolerates an alias that belongs to another ingredient', async () => {
    await db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'shared')`,
      [ids.otherCanonical],
    );
    expect(await call(actors.admin, ids.flaggedLine, ids.canonical, 'shared')).toEqual({
      status: 'ok',
    });
    expect(await aliases()).toEqual([
      { alias: 'shared', canonical_ingredient_id: ids.otherCanonical },
    ]);
    expect(await line(ids.flaggedLine)).toMatchObject({ canonical_ingredient_id: ids.canonical });
  });

  it.each([[null], [''], ['   ']])('adds no alias for %j', async (alias) => {
    await call(actors.admin, ids.flaggedLine, ids.canonical, alias);
    expect(await aliases()).toEqual([]);
  });

  it('raises when the line does not exist', async () => {
    expect(await call(actors.admin, ids.missing, ids.canonical, 'x')).toMatchObject(
      violates(NO_DATA_FOUND),
    );
    expect(await aliases()).toEqual([]);
  });

  it('raises when no ingredient is given', async () => {
    let outcome: Outcome = { status: 'ok', rows: 0 };
    try {
      await queryAs(db, actors.admin, 'select public.resolve_ingredient_line($1, null, null)', [
        ids.flaggedLine,
      ]);
    } catch (error) {
      outcome = toError(error);
    }
    expect(outcome).toMatchObject(violates(INVALID_PARAMETER));
    expect(await line(ids.flaggedLine)).toMatchObject({ needs_review: true });
  });

  it('rolls everything back when the ingredient does not exist', async () => {
    expect(await call(actors.admin, ids.flaggedLine, ids.missing, 'ghost')).toMatchObject(
      violates(FOREIGN_KEY_VIOLATION),
    );
    expect(await line(ids.flaggedLine)).toEqual({
      canonical_ingredient_id: null,
      needs_review: true,
    });
    expect(await aliases()).toEqual([]);
  });

  it('rolls the line back when the alias insert fails', async () => {
    // Force the alias insert to fail with a temporary constraint. The line
    // update runs first, so this proves the whole call rolls back.
    await db.exec(
      `alter table public.ingredient_aliases
         add constraint tmp_no_boom check (alias <> 'boom')`,
    );
    try {
      expect(await call(actors.admin, ids.flaggedLine, ids.canonical, 'boom')).toMatchObject(
        violates(CHECK_VIOLATION, 'tmp_no_boom'),
      );
      expect(await line(ids.flaggedLine)).toEqual({
        canonical_ingredient_id: null,
        needs_review: true,
      });
    } finally {
      await db.exec('alter table public.ingredient_aliases drop constraint tmp_no_boom');
    }
  });

  it.each(['outsider'] as const)('is refused for %s, and changes nothing', async (name) => {
    expect(await call(actors[name], ids.flaggedLine, ids.canonical, 'nope')).toMatchObject(
      violates(NO_DATA_FOUND),
    );
    expect(await line(ids.flaggedLine)).toEqual({
      canonical_ingredient_id: null,
      needs_review: true,
    });
    expect(await aliases()).toEqual([]);
  });

  it('gives a signed-in user who is not a member the same answer for a real and a missing line', async () => {
    const real = await call(actors.outsider, ids.flaggedLine, ids.canonical);
    const missing = await call(actors.outsider, ids.missing, ids.canonical);
    expect(real).toEqual(missing);
  });

  it('is denied to anon and service_role', async () => {
    expect(await call(anon, ids.flaggedLine, ids.canonical)).toMatchObject(denied);
    expect(await call(service, ids.flaggedLine, ids.canonical)).toMatchObject(denied);
  });

  it('runs as the caller (security invoker, empty search_path)', async () => {
    const { rows } = await db.query<{ definer: boolean; config: string[] | null }>(
      `select prosecdef as definer, proconfig as config from pg_proc
       where oid = 'public.resolve_ingredient_line(uuid, uuid, text)'::regprocedure`,
    );
    expect(rows[0]!.definer).toBe(false);
    expect(rows[0]!.config).toContain('search_path=""');
  });

  it('keeps the unique alias rule intact', async () => {
    // Guard: the function relies on the alias column being unique.
    await db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'dup')`,
      [ids.canonical],
    );
    await expect(
      db.query(
        `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'dup')`,
        [ids.otherCanonical],
      ),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });
});
