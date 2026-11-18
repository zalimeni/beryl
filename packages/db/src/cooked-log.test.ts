import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the cooked log (issue #24): who can read and write it, the
// rules on its rows, and the per-recipe stats view. Titles and dates are
// neutral test inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
};

const recipeA = '10000000-0000-4000-8000-00000000000a';
const recipeB = '10000000-0000-4000-8000-00000000000b';
const planA = '20000000-0000-4000-8000-000000000001';
const planB = '20000000-0000-4000-8000-000000000002';
const cookedId = '30000000-0000-4000-8000-000000000001';

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

type Outcome =
  | { readonly status: 'ok'; readonly rows: number }
  | { readonly status: 'error'; readonly code: string };

function isDbError(error: unknown): error is { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}

async function capture(
  run: () => Promise<{ affectedRows?: number; rows: unknown[] }>,
): Promise<Outcome> {
  try {
    const result = await run();
    return { status: 'ok', rows: result.affectedRows || result.rows.length };
  } catch (error) {
    if (isDbError(error)) return { status: 'error', code: error.code };
    throw error;
  }
}

const attempt = (actor: Actor, sql: string, params: unknown[] = []) =>
  capture(() => queryAs(db, actor, sql, params));

const ok = (rows: number) => ({ status: 'ok', rows });
const denied = { status: 'error', code: INSUFFICIENT_PRIVILEGE };
const failed = (code: string) => ({ status: 'error', code });

const insertCooked = `insert into public.cooked_meals (cooked_on, recipe_id, plan_entry_id)
  values ('2026-11-17', '${recipeB}', '${planB}')`;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`truncate public.members, public.recipes cascade;`);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
  );
  await db.query(`insert into public.recipes (id, title) values ($1, 'First'), ($2, 'Second')`, [
    recipeA,
    recipeB,
  ]);
  await db.query(
    `insert into public.plan_entries (id, planned_on, recipe_id)
     values ($1, '2026-11-16', $2), ($3, '2026-11-17', $4)`,
    [planA, recipeA, planB, recipeB],
  );
  await db.query(
    `insert into public.cooked_meals (id, cooked_on, recipe_id, plan_entry_id)
     values ($1, '2026-11-16', $2, $3)`,
    [cookedId, recipeA, planA],
  );
});

afterAll(async () => {
  await db.close();
});

const cookedCount = async () =>
  (await db.query<{ n: number }>('select count(*)::int as n from public.cooked_meals')).rows[0]!.n;

describe('cooked_meals access', () => {
  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', ok(0)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('select as %s', async (name, expected) => {
    expect(await attempt(actors[name], 'select * from public.cooked_meals')).toEqual(expected);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', denied],
    ['outsider', denied],
    ['anon', denied],
  ] as const)('insert as %s', async (name, expected) => {
    expect(await attempt(actors[name], insertCooked)).toEqual(expected);
  });

  it.each([
    ['admin', ok(1), 0],
    ['editor', ok(1), 0],
    ['groceries', ok(0), 1],
    ['outsider', ok(0), 1],
    ['anon', denied, 1],
  ] as const)('delete as %s', async (name, expected, left) => {
    expect(
      await attempt(actors[name], 'delete from public.cooked_meals where id = $1', [cookedId]),
    ).toEqual(expected);
    expect(await cookedCount()).toBe(left);
  });

  it.each([
    ['the day', `update public.cooked_meals set cooked_on = '2026-11-15'`],
    [
      'the id on insert',
      `insert into public.cooked_meals (id, recipe_id) values (gen_random_uuid(), '${recipeB}')`,
    ],
    [
      'created_at on insert',
      `insert into public.cooked_meals (created_at, recipe_id) values (now(), '${recipeB}')`,
    ],
  ])('does not let an editor write %s', async (_name, sql) => {
    expect(await attempt(actors.editor, sql)).toEqual(denied);
  });

  it('lets the server key read and write', async () => {
    expect(await attempt(service, insertCooked)).toEqual(ok(1));
    expect(await attempt(service, 'select * from public.cooked_meals')).toEqual(ok(2));
  });

  it('has row-level security on', async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where oid = 'public.cooked_meals'::regclass`,
    );
    expect(rows).toEqual([{ relrowsecurity: true }]);
  });
});

describe('cooked_meals rules', () => {
  it('defaults the day to the household date', async () => {
    await db.query(`insert into public.cooked_meals (recipe_id) values ($1)`, [recipeB]);
    const { rows } = await db.query<{ same: boolean }>(
      `select cooked_on = public.household_today() as same from public.cooked_meals
       where plan_entry_id is null`,
    );
    expect(rows).toEqual([{ same: true }]);
  });

  it('allows several unplanned meals of the same recipe', async () => {
    expect(
      await attempt(
        actors.editor,
        `insert into public.cooked_meals (cooked_on, recipe_id)
         values ('2026-11-16', $1), ('2026-11-16', $1)`,
        [recipeA],
      ),
    ).toEqual(ok(2));
  });

  it.each([
    [
      'a planned meal cooked twice',
      `insert into public.cooked_meals (recipe_id, plan_entry_id) values ('${recipeA}', '${planA}')`,
      UNIQUE_VIOLATION,
    ],
    [
      'a recipe that does not exist',
      `insert into public.cooked_meals (recipe_id) values ('10000000-0000-4000-8000-0000000000ff')`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'a plan entry that does not exist',
      `insert into public.cooked_meals (recipe_id, plan_entry_id)
       values ('${recipeA}', '20000000-0000-4000-8000-0000000000ff')`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'a date before 2000',
      `insert into public.cooked_meals (cooked_on, recipe_id) values ('1999-12-31', '${recipeB}')`,
      CHECK_VIOLATION,
    ],
    [
      'a date after 2199',
      `insert into public.cooked_meals (cooked_on, recipe_id) values ('2200-01-01', '${recipeB}')`,
      CHECK_VIOLATION,
    ],
  ])('rejects %s', async (_name, sql, code) => {
    expect(await attempt(actors.editor, sql)).toEqual(failed(code));
  });

  it('keeps the cooked meal, unplanned, when its plan entry is removed', async () => {
    expect(
      await attempt(actors.editor, 'delete from public.plan_entries where id = $1', [planA]),
    ).toEqual(ok(1));
    const { rows } = await db.query('select plan_entry_id from public.cooked_meals');
    expect(rows).toEqual([{ plan_entry_id: null }]);
  });

  it('removes cooked meals when their recipe is deleted', async () => {
    expect(
      await attempt(actors.editor, 'delete from public.recipes where id = $1', [recipeA]),
    ).toEqual(ok(1));
    expect(await cookedCount()).toBe(0);
  });
});

describe('recipe_cook_stats', () => {
  beforeEach(async () => {
    await db.query(
      `insert into public.cooked_meals (cooked_on, recipe_id)
       values ('2026-11-10', $1), ('2026-11-18', $1)`,
      [recipeA],
    );
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', ok(0)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('select as %s', async (name, expected) => {
    expect(await attempt(actors[name], 'select * from public.recipe_cook_stats')).toEqual(expected);
  });

  it('counts cooks and finds the last date', async () => {
    const { rows } = await queryAs<{ recipe_id: string; cook_count: number; last: string }>(
      db,
      actors.editor,
      `select recipe_id, cook_count, last_cooked_on::text as last from public.recipe_cook_stats`,
    );
    expect(rows).toEqual([{ recipe_id: recipeA, cook_count: 3, last: '2026-11-18' }]);
  });

  it('runs as the caller', async () => {
    const { rows } = await db.query<{ reloptions: string[] }>(
      `select reloptions from pg_class where oid = 'public.recipe_cook_stats'::regclass`,
    );
    expect(rows[0]!.reloptions).toContain('security_invoker=true');
  });
});
