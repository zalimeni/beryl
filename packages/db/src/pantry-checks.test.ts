import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261126150000_pantry_checks.sql (issue #376): who may read and
// write stock answers, and the household interval setting.

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const cumin = '20000000-0000-4000-8000-000000000001';

const actors = { admin: user(ids.admin), editor: user(ids.editor), outsider: user(ids.outsider) };

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(
    `truncate public.members, public.canonical_ingredients, public.pantry_checks cascade`,
  );
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'cumin')`, [
    cumin,
  ]);
  await db.exec(`update public.household_settings set stock_check_days = 7`);
});

afterAll(async () => {
  await db.close();
});

type Row = Record<string, unknown>;
const q = async (actor: Actor, sql: string, params: unknown[] = []): Promise<Row[]> =>
  (await queryAs<Row>(db, actor, sql, params)).rows;
const code = async (actor: Actor, sql: string, params: unknown[] = []): Promise<string> => {
  try {
    await queryAs(db, actor, sql, params);
    return 'ok';
  } catch (error) {
    return (error as { code: string }).code;
  }
};
const answer = (actor: Actor, level = 'some') =>
  code(actor, `insert into public.pantry_checks (canonical_ingredient_id, level) values ($1, $2)`, [
    cumin,
    level,
  ]);

describe('pantry_checks access', () => {
  it.each([
    ['admin', 'ok'],
    ['editor', 'ok'],
    ['outsider', INSUFFICIENT_PRIVILEGE],
  ] as const)('%s inserting an answer: %s', async (name, expected) => {
    expect(await answer(actors[name])).toBe(expected);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('%s holds no right to read or write', async (_name, actor) => {
    expect(await code(actor, 'select * from public.pantry_checks')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await answer(actor)).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each([
    ['admin', 1],
    ['editor', 1],
    ['outsider', 0],
  ] as const)('%s reads: %s row', async (name, count) => {
    await answer(actors.editor);
    expect(await q(actors[name], 'select * from public.pantry_checks')).toHaveLength(count);
  });

  it('records the caller and the time, whatever the client says', async () => {
    await answer(actors.editor, 'out');
    const rows = await q(
      actors.admin,
      'select level, checked_by, checked_at from public.pantry_checks',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ level: 'out', checked_by: ids.editor });
    expect(rows[0]!.checked_at).toBeInstanceOf(Date);
  });

  it.each([
    ['checked_by', `'${ids.admin}'`],
    ['checked_at', `'2020-01-01T00:00:00Z'`],
    ['id', `'30000000-0000-4000-8000-000000000001'`],
  ])('refuses an insert that sets %s', async (column, value) => {
    expect(
      await code(
        actors.editor,
        `insert into public.pantry_checks (canonical_ingredient_id, level, ${column})
         values ($1, 'some', ${value})`,
        [cumin],
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('needs a level and a real ingredient', async () => {
    expect(
      await code(
        actors.editor,
        `insert into public.pantry_checks (canonical_ingredient_id, level) values ($1, null)`,
        [cumin],
      ),
    ).toBe(NOT_NULL_VIOLATION);
    expect(
      await code(
        actors.editor,
        `insert into public.pantry_checks (canonical_ingredient_id, level)
         values ('20000000-0000-4000-8000-0000000000ff', 'some')`,
      ),
    ).toBe('23503');
  });

  it('keeps every answer: nobody updates or deletes one', async () => {
    await answer(actors.editor);
    await answer(actors.editor, 'out');
    expect(await code(actors.admin, `update public.pantry_checks set level = 'some'`)).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect(await code(actors.admin, 'delete from public.pantry_checks')).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect(await q(actors.admin, 'select * from public.pantry_checks')).toHaveLength(2);
  });

  it('goes with the catalog ingredient', async () => {
    await answer(actors.editor);
    await db.query('delete from public.canonical_ingredients where id = $1', [cumin]);
    const { rows } = await db.query('select * from public.pantry_checks');
    expect(rows).toHaveLength(0);
  });

  it('keeps the answer but forgets the member when the member is deleted', async () => {
    await answer(actors.editor);
    await db.query('delete from public.members where user_id = $1', [ids.editor]);
    await db.query('delete from auth.users where id = $1', [ids.editor]);
    const { rows } = await db.query<{ level: string; checked_by: string | null }>(
      'select level, checked_by from public.pantry_checks',
    );
    expect(rows).toEqual([{ level: 'some', checked_by: null }]);
    await createAuthUser(db, ids.editor);
  });

  it('has row-level security on and a uuid key', async () => {
    const { rows } = await db.query<{ rls: boolean; type: string }>(
      `select c.relrowsecurity as rls, a.atttypid::regtype::text as type
       from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'id'
       where c.oid = 'public.pantry_checks'::regclass`,
    );
    expect(rows[0]).toEqual({ rls: true, type: 'uuid' });
  });
});

describe('household_settings.stock_check_days', () => {
  it('defaults to 7', async () => {
    const { rows } = await db.query<{ d: number }>(
      `select column_default as d from information_schema.columns
       where table_name = 'household_settings' and column_name = 'stock_check_days'`,
    );
    expect(String(rows[0]!.d)).toBe('7');
  });

  it.each([
    [1, 'ok'],
    [14, 'ok'],
    [90, 'ok'],
    [0, CHECK_VIOLATION],
    [91, CHECK_VIOLATION],
    [-3, CHECK_VIOLATION],
  ])('an editor setting %s days: %s', async (days, expected) => {
    expect(
      await code(actors.editor, `update public.household_settings set stock_check_days = $1`, [
        days,
      ]),
    ).toBe(expected);
  });

  it('refuses null', async () => {
    expect(
      await code(actors.editor, `update public.household_settings set stock_check_days = null`),
    ).toBe(NOT_NULL_VIOLATION);
  });

  it.each([
    ['an admin', actors.admin, 30],
    ['an editor', actors.editor, 30],
    ['a non-member', actors.outsider, 7],
  ])('%s changes the interval: it becomes %s', async (_name, actor, expected) => {
    await q(actor, `update public.household_settings set stock_check_days = 30`);
    const { rows } = await db.query<{ d: number }>(
      `select stock_check_days as d from public.household_settings`,
    );
    expect(rows[0]!.d).toBe(expected);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('%s cannot change it', async (_name, actor) => {
    expect(await code(actor, `update public.household_settings set stock_check_days = 30`)).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});
