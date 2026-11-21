import { readFile } from 'node:fs/promises';
import type { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { createMigratedDb, seedFile } from './migrated-db';

// Tests for supabase/seed.sql: test people and recipes for local stacks and
// Supabase preview branches (issue #247). The test shim has no password
// column, so the "platform" cases add the columns the seed writes, with
// stand-ins for the pgcrypto functions. They check the seed's own logic,
// not the Supabase Auth server.

let db: PGlite | undefined;

afterEach(async () => {
  await db?.close();
  db = undefined;
});

/** Give the shim the auth parts the seed writes, as on the platform. */
const PLATFORM_SHAPE = `
alter table auth.users
  add column instance_id uuid,
  add column aud text,
  add column role text,
  add column encrypted_password text,
  add column raw_app_meta_data jsonb,
  add column raw_user_meta_data jsonb,
  add column created_at timestamptz,
  add column updated_at timestamptz,
  add column confirmation_token text,
  add column recovery_token text,
  add column email_change_token_new text,
  add column email_change text;
create table auth.identities (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  provider_id text not null,
  provider text not null,
  identity_data jsonb not null,
  last_sign_in_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);
create schema extensions;
create function extensions.gen_salt(kind text) returns text
  language sql as $$ select 'salt:' || kind $$;
create function extensions.crypt(password text, salt text) returns text
  language sql as $$ select salt || ':hashed' $$;
`;

const NON_SEED_USER = `insert into auth.users (id, email)
  values ('00000000-0000-4000-8000-000000000001', 'someone@example.test')`;

async function count(conn: PGlite, table: string): Promise<number> {
  const result = await conn.query<{ n: number }>(`select count(*)::int as n from ${table}`);
  return result.rows[0]?.n ?? 0;
}

async function seeded(options: { platform: boolean }): Promise<PGlite> {
  db = await createMigratedDb();
  if (options.platform) await db.exec(PLATFORM_SHAPE);
  await db.exec(await readFile(seedFile, 'utf8'));
  return db;
}

describe('seed.sql', () => {
  it('adds recipes, ingredient lines, and one settings row with the test people', async () => {
    const conn = await seeded({ platform: true });
    expect(await count(conn, 'recipes')).toBe(3);
    expect(await count(conn, 'recipe_ingredients')).toBe(12);
    expect(await count(conn, 'household_settings')).toBe(1);
  });

  it('adds no people and no recipes where auth.users has no password column', async () => {
    const conn = await seeded({ platform: false });
    expect(await count(conn, 'auth.users')).toBe(0);
    expect(await count(conn, 'recipes')).toBe(0);
  });

  it('adds one member for each role on a database shaped like the platform', async () => {
    const conn = await seeded({ platform: true });
    const members = await conn.query<{ role: string; email: string }>(
      `select m.role::text as role, u.email
       from members m join auth.users u on u.id = m.user_id
       order by m.role`,
    );
    expect(members.rows).toEqual([
      { role: 'admin', email: 'e2e-admin@example.test' },
      { role: 'editor', email: 'e2e-editor@example.test' },
      { role: 'groceries', email: 'e2e-groceries@example.test' },
    ]);
    const identities = await conn.query<{ n: number }>(
      'select count(*)::int as n from auth.identities',
    );
    expect(identities.rows[0]?.n).toBe(3);
  });

  it('adds nothing a second time', async () => {
    const conn = await seeded({ platform: true });
    await conn.exec(await readFile(seedFile, 'utf8'));
    const counts = await conn.query<{ users: number; recipes: number }>(
      `select (select count(*)::int from auth.users) as users,
              (select count(*)::int from recipes) as recipes`,
    );
    expect(counts.rows[0]).toEqual({ users: 3, recipes: 3 });
  });

  it('adds no people to a database that already has one', async () => {
    db = await createMigratedDb();
    await db.exec(PLATFORM_SHAPE);
    await db.exec(NON_SEED_USER);
    await db.exec(await readFile(seedFile, 'utf8'));
    expect(await count(db, 'members')).toBe(0);
  });

  it('inserts nothing when a non-seed user exists and recipes is empty', async () => {
    db = await createMigratedDb();
    await db.exec(PLATFORM_SHAPE);
    await db.exec(NON_SEED_USER);
    await db.exec('delete from household_settings');
    await db.exec(await readFile(seedFile, 'utf8'));
    expect(await count(db, 'auth.users')).toBe(1);
    expect(await count(db, 'members')).toBe(0);
    expect(await count(db, 'recipes')).toBe(0);
    expect(await count(db, 'recipe_ingredients')).toBe(0);
    expect(await count(db, 'household_settings')).toBe(0);
  });
});
