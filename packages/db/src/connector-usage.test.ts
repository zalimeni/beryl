import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';

// Random ids, not real users.
const ids = {
  member: '00000000-0000-4000-8000-0000000000a1',
  other: '00000000-0000-4000-8000-0000000000a2',
  outsider: '00000000-0000-4000-8000-0000000000a3',
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.connector_usage cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'editor'), ($2, 'editor')`,
    [ids.member, ids.other],
  );
});

afterAll(async () => {
  await db.close();
});

async function errorCode(actor: Actor, sql: string): Promise<string | null> {
  try {
    await queryAs(db, actor, sql);
    return null;
  } catch (error) {
    return String((error as { code?: unknown }).code);
  }
}

async function lastUsed(id: string): Promise<Date | null> {
  const { rows } = await db.query<{ last_used_at: Date }>(
    'select last_used_at from public.connector_usage where user_id = $1',
    [id],
  );
  return rows[0]?.last_used_at ?? null;
}

describe('connector_touch and connector_status', () => {
  it('reports nothing before any use', async () => {
    const { rows } = await queryAs(db, user(ids.member), 'select public.connector_status() as t');
    expect(rows).toEqual([{ t: null }]);
  });

  it('records the caller and shows it back to them only', async () => {
    await queryAs(db, user(ids.member), 'select public.connector_touch()');
    expect(await lastUsed(ids.member)).toBeInstanceOf(Date);
    expect(await lastUsed(ids.other)).toBeNull();
    const mine = await queryAs<{ t: Date | null }>(
      db,
      user(ids.member),
      'select public.connector_status() as t',
    );
    expect(mine.rows[0]?.t).toBeInstanceOf(Date);
    const theirs = await queryAs(db, user(ids.other), 'select public.connector_status() as t');
    expect(theirs.rows).toEqual([{ t: null }]);
  });

  it('records nothing for a signed-in person who is not a member', async () => {
    await queryAs(db, user(ids.outsider), 'select public.connector_touch()');
    expect(await lastUsed(ids.outsider)).toBeNull();
  });

  it.each([
    ['5 minutes', false],
    ['11 minutes', true],
  ])('with a last use %s ago, a new write is %s', async (age, written) => {
    await db.query(
      `insert into public.connector_usage (user_id, last_used_at)
       values ($1, now() - $2::interval)`,
      [ids.member, age],
    );
    const before = await lastUsed(ids.member);
    await queryAs(db, user(ids.member), 'select public.connector_touch()');
    const after = await lastUsed(ids.member);
    expect(after !== null && before !== null && after > before).toBe(written);
  });

  it('is removed with the user', async () => {
    await queryAs(db, user(ids.member), 'select public.connector_touch()');
    await db.query('delete from public.members where user_id = $1', [ids.member]);
    await db.query('delete from auth.users where id = $1', [ids.member]);
    expect(await lastUsed(ids.member)).toBeNull();
    await createAuthUser(db, ids.member);
  });
});

describe('connector_usage access', () => {
  it.each([
    ['anon', anon],
    ['authenticated', user(ids.member)],
    ['service_role', service],
  ])('gives %s no right on the table', async (_name, actor) => {
    expect(await errorCode(actor, 'select * from public.connector_usage')).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect(
      await errorCode(
        actor,
        `insert into public.connector_usage (user_id, last_used_at)
         values ('${ids.member}', now())`,
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await errorCode(actor, 'update public.connector_usage set last_used_at = now()')).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it('has row-level security on', async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where oid = 'public.connector_usage'::regclass`,
    );
    expect(rows).toEqual([{ relrowsecurity: true }]);
  });

  it.each(['public.connector_touch()', 'public.connector_status()'])(
    'lets only authenticated execute %s, and runs it with an empty search path',
    async (fn) => {
      const { rows } = await db.query<{ role: string; allowed: boolean }>(
        `select r as role, has_function_privilege(r, $1, 'execute') as allowed
         from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
        [fn],
      );
      expect(rows).toEqual([
        { role: 'anon', allowed: false },
        { role: 'authenticated', allowed: true },
        { role: 'service_role', allowed: false },
      ]);
      const config = await db.query<{ proconfig: string[] | null; prosecdef: boolean }>(
        `select proconfig, prosecdef from pg_proc where oid = $1::regprocedure`,
        [fn],
      );
      expect(config.rows[0]?.prosecdef).toBe(true);
      expect(config.rows[0]?.proconfig).toContain('search_path=""');
    },
  );
});
