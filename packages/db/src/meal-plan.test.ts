import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the meal plan table (issue #23): who can read and write it, and
// the rules on its rows. Recipe titles and dates are neutral test inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const INVALID_TEXT_REPRESENTATION = '22P02';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
};

const recipeA = '10000000-0000-4000-8000-00000000000a';
const recipeB = '10000000-0000-4000-8000-00000000000b';
const entryId = '20000000-0000-4000-8000-000000000001';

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

// A select reports the rows it returned; a write reports the rows it changed.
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

const insertEntry = `insert into public.plan_entries (planned_on, slot, recipe_id)
  values ('2026-11-17', 'weeknight_meal', '${recipeB}')`;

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
    `insert into public.plan_entries (id, planned_on, slot, recipe_id)
     values ($1, '2026-11-16', 'prep_session', $2)`,
    [entryId, recipeA],
  );
});

afterAll(async () => {
  await db.close();
});

const entryCount = async () =>
  (await db.query<{ n: number }>('select count(*)::int as n from public.plan_entries')).rows[0]!.n;

describe('plan_entries access', () => {
  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', ok(0)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('select as %s', async (name, expected) => {
    expect(await attempt(actors[name], 'select * from public.plan_entries')).toEqual(expected);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', denied],
    ['outsider', denied],
    ['anon', denied],
  ] as const)('insert as %s', async (name, expected) => {
    expect(await attempt(actors[name], insertEntry)).toEqual(expected);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', ok(0)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('swap the recipe as %s', async (name, expected) => {
    expect(
      await attempt(actors[name], 'update public.plan_entries set recipe_id = $1 where id = $2', [
        recipeB,
        entryId,
      ]),
    ).toEqual(expected);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', ok(0)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('delete as %s', async (name, expected) => {
    expect(
      await attempt(actors[name], 'delete from public.plan_entries where id = $1', [entryId]),
    ).toEqual(expected);
    expect(await entryCount()).toBe(expected.status === 'ok' && expected.rows === 1 ? 0 : 1);
  });

  it('lets the server key read and write', async () => {
    expect(await attempt(service, insertEntry)).toEqual(ok(1));
    expect(await attempt(service, 'select * from public.plan_entries')).toEqual(ok(2));
  });

  it.each([
    ['the id', `update public.plan_entries set id = gen_random_uuid()`],
    ['created_at', `update public.plan_entries set created_at = now()`],
    [
      'the id on insert',
      `insert into public.plan_entries (id, planned_on, recipe_id)
       values (gen_random_uuid(), '2026-11-18', '${recipeB}')`,
    ],
  ])('does not let an editor write %s', async (_name, sql) => {
    expect(await attempt(actors.editor, sql)).toEqual(denied);
  });

  it('has row-level security on', async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where oid = 'public.plan_entries'::regclass`,
    );
    expect(rows).toEqual([{ relrowsecurity: true }]);
  });
});

describe('plan_entries rules', () => {
  it('defaults the slot to a weeknight meal and stamps updated_at', async () => {
    await db.query(
      `insert into public.plan_entries (planned_on, recipe_id) values ('2026-11-19', $1)`,
      [recipeB],
    );
    const { rows } = await db.query<{ slot: string }>(
      `select slot from public.plan_entries where planned_on = '2026-11-19'`,
    );
    expect(rows).toEqual([{ slot: 'weeknight_meal' }]);

    const before = await db.query<{ updated_at: Date }>(
      'select updated_at from public.plan_entries where id = $1',
      [entryId],
    );
    await db.exec(`select pg_sleep(0.01)`);
    await db.query(`update public.plan_entries set slot = 'leftovers' where id = $1`, [entryId]);
    const after = await db.query<{ updated_at: Date }>(
      'select updated_at from public.plan_entries where id = $1',
      [entryId],
    );
    expect(after.rows[0]!.updated_at.getTime()).toBeGreaterThan(
      before.rows[0]!.updated_at.getTime(),
    );
  });

  it('allows several meals on one day', async () => {
    expect(
      await attempt(
        actors.editor,
        `insert into public.plan_entries (planned_on, slot, recipe_id)
         values ('2026-11-16', 'weeknight_meal', $1), ('2026-11-16', 'leftovers', $2)`,
        [recipeA, recipeB],
      ),
    ).toEqual(ok(2));
  });

  it.each([
    [
      'the same recipe twice in one slot on one day',
      `insert into public.plan_entries (planned_on, slot, recipe_id)
       values ('2026-11-16', 'prep_session', '${recipeA}')`,
      UNIQUE_VIOLATION,
    ],
    [
      'a recipe that does not exist',
      `insert into public.plan_entries (planned_on, recipe_id)
       values ('2026-11-16', '10000000-0000-4000-8000-0000000000ff')`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'a date before 2000',
      `insert into public.plan_entries (planned_on, recipe_id) values ('1999-12-31', '${recipeB}')`,
      CHECK_VIOLATION,
    ],
    [
      'a date after 2199',
      `insert into public.plan_entries (planned_on, recipe_id) values ('2200-01-01', '${recipeB}')`,
      CHECK_VIOLATION,
    ],
    [
      'an unknown slot',
      `insert into public.plan_entries (planned_on, slot, recipe_id)
       values ('2026-11-16', 'brunch', '${recipeB}')`,
      INVALID_TEXT_REPRESENTATION,
    ],
  ])('rejects %s', async (_name, sql, code) => {
    expect(await attempt(actors.editor, sql)).toEqual(failed(code));
  });

  it('removes plan entries when their recipe is deleted', async () => {
    expect(
      await attempt(actors.editor, 'delete from public.recipes where id = $1', [recipeA]),
    ).toEqual(ok(1));
    expect(await entryCount()).toBe(0);
  });
});
