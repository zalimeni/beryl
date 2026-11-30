import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_PARAMETER = '22023';
const INVALID_TEXT_REPRESENTATION = '22P02';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  flagged: '10000000-0000-4000-8000-000000000001',
  clean: '10000000-0000-4000-8000-000000000002',
  empty: '10000000-0000-4000-8000-000000000003',
  missing: '10000000-0000-4000-8000-0000000000ff',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.outsider]) {
    await createAuthUser(db, id);
  }
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(
    `insert into public.recipes (id, title, steps)
     values ($1, 'Flagged', '{Beat.}'), ($2, 'Clean', '{Beat.}'), ($3, 'Empty', '{Beat.}')`,
    [ids.flagged, ids.clean, ids.empty],
  );
  await db.query(
    `insert into public.recipe_ingredients (recipe_id, position, original_text, needs_review)
     values ($1, 0, 'a line', false), ($1, 1, 'a flagged line', true), ($2, 0, 'a line', false)`,
    [ids.flagged, ids.clean],
  );
});

afterAll(async () => {
  await db.close();
});

function dbError(error: unknown): { code: string; message: string } {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return error as { code: string; message: string };
  }
  throw error;
}

async function errorOf(run: () => Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await run();
  } catch (error) {
    return dbError(error);
  }
  throw new Error('expected the statement to fail');
}

/** Call set_recipes_status as an actor. Returns the number changed. */
async function setStatus(actor: Actor, recipeIds: unknown, status: string | null) {
  const { rows } = await queryAs<{ changed: number }>(
    db,
    actor,
    'select public.set_recipes_status($1::uuid[], $2::public.recipe_status) as changed',
    [recipeIds, status],
  );
  return rows[0]!.changed;
}

async function statuses() {
  const { rows } = await db.query<{ id: string; status: string; reviewed: boolean }>(
    `select id, status, reviewed_at is not null as reviewed from public.recipes order by id`,
  );
  return rows;
}

describe('recipe_list view', () => {
  it('marks recipes that have a flagged line', async () => {
    const { rows } = await queryAs<{ id: string; needs_review: boolean }>(
      db,
      actors.editor,
      'select id, needs_review from public.recipe_list order by id',
    );
    expect(rows).toEqual([
      { id: ids.flagged, needs_review: true },
      { id: ids.clean, needs_review: false },
      // No ingredient lines: a missing part is marked too (#401).
      { id: ids.empty, needs_review: true },
    ]);
  });

  // A recipe with any flagged line has the marker, a new wording included.
  // unmatched_only tells the two cases apart. The marker and the To fix
  // badge (attention_summary.recipes_needing_check) use one rule.
  it.each([
    ['a new wording', { onlyUnmatched: true, item: 'sumac' }, true, true],
    ['a flagged line with no item to group by', { onlyUnmatched: true, item: null }, true, false],
    ['a doubtful reading', { onlyUnmatched: false, item: 'sumac' }, true, false],
  ])('marks %s: needs_review %s, unmatched_only %s', async (_label, line, marked, only) => {
    await db.query(`delete from public.recipe_ingredients`);
    await db.query(
      `insert into public.recipe_ingredients
         (recipe_id, position, original_text, item, flag_only_unmatched, needs_review)
       values ($1, 0, 'sumac', $2, $3, true)`,
      [ids.empty, line.item, line.onlyUnmatched],
    );
    const { rows } = await queryAs<{ needs_review: boolean; unmatched_only: boolean }>(
      db,
      actors.editor,
      'select needs_review, unmatched_only from public.recipe_list where id = $1',
      [ids.empty],
    );
    expect(rows).toEqual([{ needs_review: marked, unmatched_only: only }]);
    const { rows: counts } = await queryAs<{ marked: number; badge: number }>(
      db,
      actors.editor,
      `select (select count(*) from public.recipe_list where needs_review)::int as marked,
              (select recipes_needing_check from public.attention_summary) as badge`,
    );
    expect(counts[0]?.marked).toBe(counts[0]?.badge);
  });

  it('is not unmatched_only when a new wording sits beside a line to fix', async () => {
    await db.query(
      `insert into public.recipe_ingredients
         (recipe_id, position, original_text, item, flag_only_unmatched, needs_review)
       values ($1, 2, 'sumac', 'sumac', true, true)`,
      [ids.flagged],
    );
    const { rows } = await queryAs(
      db,
      actors.editor,
      'select needs_review, unmatched_only from public.recipe_list where id = $1',
      [ids.flagged],
    );
    expect(rows).toEqual([{ needs_review: true, unmatched_only: false }]);
  });

  it('is not unmatched_only when a person reported the line wrong', async () => {
    await db.query(`delete from public.recipe_ingredients`);
    const { rows: lines } = await db.query<{ id: string }>(
      `insert into public.recipe_ingredients
         (recipe_id, position, original_text, item, flag_only_unmatched, needs_review)
       values ($1, 0, 'sumac', 'sumac', true, true) returning id`,
      [ids.empty],
    );
    await db.query(
      `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind)
       values ($1, '2', '{"item": "x"}'::jsonb, null, 'reported_wrong')`,
      [lines[0]!.id],
    );
    const { rows } = await queryAs(
      db,
      actors.editor,
      'select needs_review, unmatched_only from public.recipe_list where id = $1',
      [ids.empty],
    );
    expect(rows).toEqual([{ needs_review: true, unmatched_only: false }]);
  });

  it('has unmatched_only false for a clean recipe', async () => {
    const { rows } = await queryAs(
      db,
      actors.editor,
      'select needs_review, unmatched_only from public.recipe_list where id = $1',
      [ids.clean],
    );
    expect(rows).toEqual([{ needs_review: false, unmatched_only: false }]);
  });

  it.each([
    ['admin', 3],
    ['editor', 3],
    ['outsider', 0],
  ] as const)('shows %s %i rows', async (name, expected) => {
    const { rows } = await queryAs(db, actors[name], 'select id from public.recipe_list');
    expect(rows).toHaveLength(expected);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('refuses %s', async (_name, actor) => {
    const error = await errorOf(() => queryAs(db, actor, 'select id from public.recipe_list'));
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('runs with the caller rights', async () => {
    const { rows } = await db.query<{ options: string[] | null }>(
      `select c.reloptions as options from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = 'recipe_list'`,
    );
    expect(rows[0]!.options).toContain('security_invoker=true');
  });

  it('hides flagged lines a role cannot read', async () => {
    // A signed-in user who is not a member reads no recipes or lines.
    const { rows } = await queryAs(
      db,
      actors.outsider,
      'select id from public.recipe_list where needs_review',
    );
    expect(rows).toEqual([]);
  });
});

describe('recipe_list search_text', () => {
  const searchable = '10000000-0000-4000-8000-000000000004';

  beforeEach(async () => {
    // A made-up recipe whose title has none of the words searched for.
    await db.query(
      `insert into public.recipes (id, title, source_name, notes, steps)
       values ($1, 'Weeknight Bowl', 'A Shelf Cookbook', 'Double the Garlic', array['Add saffron'])`,
      [searchable],
    );
    await db.query(
      `insert into public.recipe_ingredients (recipe_id, position, original_text)
       values ($1, 1, '1 lb Chicken thighs'), ($1, 0, '2 cups cooked rice')`,
      [searchable],
    );
  });

  /** The ids a search finds, as the list asks: one ilike per word. */
  async function search(actor: Actor, words: string[]) {
    const where = words.map((_, n) => `search_text ilike $${n + 1}`).join(' and ');
    const { rows } = await queryAs<{ id: string }>(
      db,
      actor,
      `select id from public.recipe_list where ${where} order by id`,
      words.map((word) => `%${word}%`),
    );
    return rows.map((row) => row.id);
  }

  it('is a security invoker view that only authenticated can read', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role, has_table_privilege(r, 'public.recipe_list', 'select') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r
       order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
    const { rows: options } = await db.query<{ options: string[] }>(
      `select reloptions as options from pg_class where oid = 'public.recipe_list'::regclass`,
    );
    expect(options[0]!.options).toContain('security_invoker=true');
    const { rows: acl } = await db.query<{ acl: string[] }>(
      `select relacl::text[] as acl from pg_class where oid = 'public.recipe_list'::regclass`,
    );
    expect(acl[0]!.acl.filter((entry) => entry.startsWith('='))).toEqual([]);
  });

  it('keeps the earlier columns in order, then search_text, tags, courses, image_path, unmatched_only, the missing parts, created_at, and source_kind', async () => {
    const { rows } = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'recipe_list' order by ordinal_position`,
    );
    expect(rows.map((row) => row.column_name)).toEqual([
      'id',
      'title',
      'status',
      'role',
      'active_minutes',
      'unattended_minutes',
      'reviewed_at',
      'updated_at',
      'needs_review',
      'search_text',
      'tags',
      'courses',
      'image_path',
      'unmatched_only',
      'missing_ingredients',
      'missing_steps',
      'created_at',
      'source_kind',
    ]);
  });

  it('joins the title, source, notes, and lines in order, in lowercase', async () => {
    const { rows } = await queryAs<{ search_text: string }>(
      db,
      actors.editor,
      'select search_text from public.recipe_list where id = $1',
      [searchable],
    );
    expect(rows[0]!.search_text).toBe(
      'weeknight bowl a shelf cookbook double the garlic 2 cups cooked rice 1 lb chicken thighs',
    );
  });

  it('gives a recipe with no lines and no notes its title', async () => {
    const { rows } = await queryAs<{ search_text: string }>(
      db,
      actors.editor,
      'select search_text from public.recipe_list where id = $1',
      [ids.empty],
    );
    expect(rows[0]!.search_text.trim()).toBe('empty');
  });

  it.each([
    ['two ingredient words', ['chicken', 'rice'], [searchable]],
    ['a notes word', ['garlic'], [searchable]],
    ['a source word', ['cookbook'], [searchable]],
    ['a title word', ['bowl'], [searchable]],
    ['capitals', ['CHICKEN'], [searchable]],
    ['a word in another recipe line', ['line'], [ids.flagged, ids.clean]],
    ['one word that matches nothing', ['chicken', 'beef'], []],
    ['a word only in the steps', ['saffron'], []],
  ])('finds by %s', async (_name, words, expected) => {
    expect(await search(actors.editor, words)).toEqual(expected);
  });

  it.each(['outsider'] as const)('finds nothing for %s', async (name) => {
    expect(await search(actors[name], ['chicken'])).toEqual([]);
    const { rows } = await queryAs(db, actors[name], 'select id from public.recipe_list');
    expect(rows).toEqual([]);
  });
});

describe('set_recipes_status()', () => {
  it.each(['admin', 'editor'] as const)('lets %s change many recipes at once', async (name) => {
    const changed = await setStatus(actors[name], [ids.flagged, ids.clean], 'keep');
    expect(changed).toBe(2);
    expect(await statuses()).toEqual([
      { id: ids.flagged, status: 'keep', reviewed: false },
      { id: ids.clean, status: 'keep', reviewed: false },
      { id: ids.empty, status: 'to_try', reviewed: false },
    ]);
  });

  it.each(['to_try', 'keep', 'retired'])(
    'never sets or clears reviewed_at when the status becomes %s',
    async (status) => {
      await db.query(`update public.recipes set reviewed_at = $2 where id = $1`, [
        ids.clean,
        '2026-10-01T00:00:00Z',
      ]);
      await setStatus(actors.editor, [ids.flagged, ids.clean], status);
      const { rows } = await db.query<{ id: string; reviewed_at: Date | null }>(
        `select id, reviewed_at from public.recipes where id in ($1, $2)`,
        [ids.flagged, ids.clean],
      );
      const byId = new Map(rows.map((row) => [row.id, row.reviewed_at]));
      expect(byId.get(ids.flagged)).toBeNull();
      expect(byId.get(ids.clean)?.toISOString()).toBe('2026-10-01T00:00:00.000Z');
    },
  );

  it('keeps unreviewed recipes in the "not reviewed" filter', async () => {
    await setStatus(actors.editor, [ids.flagged, ids.clean, ids.empty], 'keep');
    const { rows } = await queryAs<{ id: string }>(
      db,
      actors.editor,
      'select id from public.recipe_list where reviewed_at is null order by id',
    );
    expect(rows).toHaveLength(3);
  });

  it('leaves reviewed_at alone for a single plain status update', async () => {
    await db.query(`update public.recipes set reviewed_at = $2 where id = $1`, [
      ids.clean,
      '2026-10-01T00:00:00Z',
    ]);
    // setRecipeStatus is a plain update of the status column, as the editor's
    // quick buttons do.
    await queryAs(
      db,
      actors.editor,
      `update public.recipes set status = 'retired' where id = any ($1::uuid[])`,
      [[ids.flagged, ids.clean]],
    );
    const { rows } = await db.query<{ id: string; status: string; reviewed: boolean }>(
      `select id, status, reviewed_at is not null as reviewed
         from public.recipes where id in ($1, $2) order by id`,
      [ids.flagged, ids.clean],
    );
    expect(rows).toEqual([
      { id: ids.flagged, status: 'retired', reviewed: false },
      { id: ids.clean, status: 'retired', reviewed: true },
    ]);
  });

  it.each(['outsider'] as const)('changes nothing for %s', async (name) => {
    const changed = await setStatus(actors[name], [ids.flagged, ids.clean], 'keep');
    expect(changed).toBe(0);
    expect((await statuses()).every((row) => row.status === 'to_try' && !row.reviewed)).toBe(true);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('cannot be called by %s', async (_name, actor) => {
    const error = await errorOf(() => setStatus(actor, [ids.flagged], 'keep'));
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('skips ids that do not exist and counts a repeated id once', async () => {
    const changed = await setStatus(actors.editor, [ids.clean, ids.clean, ids.missing], 'retired');
    expect(changed).toBe(1);
  });

  it('allows 200 ids', async () => {
    const many = [ids.clean, ...Array.from({ length: 199 }, () => randomUUID())];
    expect(await setStatus(actors.editor, many, 'keep')).toBe(1);
  });

  it.each([
    ['a null list', null, 'keep', INVALID_PARAMETER],
    ['an empty list', [], 'keep', INVALID_PARAMETER],
    ['a null status', [ids.clean], null, INVALID_PARAMETER],
    ['a null id', [ids.clean, null], 'keep', INVALID_PARAMETER],
    ['a nested list', [[ids.clean], [ids.flagged]], 'keep', INVALID_PARAMETER],
    ['201 ids', Array.from({ length: 201 }, () => randomUUID()), 'keep', INVALID_PARAMETER],
    ['a malformed id', ['not-a-uuid'], 'keep', INVALID_TEXT_REPRESENTATION],
    ['an unknown status', [ids.clean], 'maybe', '22P02'],
  ])('refuses %s', async (_name, recipeIds, status, code) => {
    const error = await errorOf(() => setStatus(actors.admin, recipeIds, status));
    expect(error.code).toBe(code);
    expect((await statuses()).every((row) => row.status === 'to_try')).toBe(true);
  });

  it('grants execute to authenticated only', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role,
         has_function_privilege(r, 'public.set_recipes_status(uuid[], public.recipe_status)', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });
});

describe('recipe_list paging', () => {
  // The list's own query: newest updated first, then id, one extra row.
  const ORDER = 'order by updated_at desc, id';

  /**
   * 450 made-up recipes in three batches. Each batch shares one
   * `updated_at`, as after an import, so the id breaks the ties.
   */
  async function addRecipes() {
    await db.exec('truncate public.recipes cascade');
    for (const [batch, day] of [
      [0, '2026-11-01'],
      [1, '2026-11-02'],
      [2, '2026-11-03'],
    ] as const) {
      await db.query(
        `insert into public.recipes (title, status, role, active_minutes, reviewed_at, updated_at)
         select
           (array['Soup', 'Stew', 'Bake', 'Salad', 'Curry'])[1 + n % 5] || ' ' || n,
           (array['to_try', 'keep', 'retired'])[1 + n % 3]::public.recipe_status,
           (array['quick', 'prep', 'either'])[1 + (n / 3) % 3]::public.recipe_role,
           case when n % 4 = 0 then null else n % 90 + 5 end,
           case when n % 2 = 0 then null else timestamptz '2026-10-01' end,
           $1::timestamptz
         from generate_series($2::int, $2::int + 149) as n`,
        [day, batch * 150],
      );
    }
  }

  async function page(where: string, params: unknown[], limit: number) {
    const { rows } = await queryAs<{ id: string }>(
      db,
      actors.editor,
      `select id from public.recipe_list where ${where} ${ORDER} limit ${limit + 1}`,
      params,
    );
    return rows.map((row) => row.id);
  }

  it.each([
    ['no filters', `status in ('to_try', 'keep')`, [], 300],
    ['all statuses', 'true', [], 450],
    ['a search', `title ilike $1`, ['%soup%'], 90],
    [
      'search and every filter',
      `title ilike $1 and role in ('quick', 'either') and active_minutes <= 90
       and reviewed_at is not null`,
      ['%a%'],
      null,
    ],
  ])('with %s, "Load more" reaches every match once in order', async (_, where, params, count) => {
    await addRecipes();
    const { rows } = await queryAs<{ id: string }>(
      db,
      actors.editor,
      `select id from public.recipe_list where ${where} ${ORDER}`,
      params,
    );
    const all = rows.map((row) => row.id);
    expect(all.length).toBeGreaterThan(40);
    if (count !== null) expect(all).toHaveLength(count);

    let previous: string[] = [];
    for (let limit = 20; ; limit += 20) {
      const ids = await page(where, params, limit);
      const shown = ids.slice(0, limit);
      expect(shown).toEqual(all.slice(0, shown.length));
      expect(shown.slice(0, previous.length)).toEqual(previous);
      previous = shown;
      if (ids.length <= limit) break;
    }
    expect(previous).toEqual(all);
    expect(new Set(previous).size).toBe(previous.length);
  });
});
