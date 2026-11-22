import { readFile } from 'node:fs/promises';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createMigratedDb, seedFile } from './migrated-db';

// Tests for supabase/seed.sql: test people and recipes for local stacks and
// Supabase preview branches (issue #247). The test shim has no password
// column, so the "platform" cases add the columns the seed writes, with
// stand-ins for the pgcrypto functions. They check the seed's own logic,
// not the Supabase Auth server.

// Applying every migration takes seconds, and the full `pnpm test` runs every
// package at once on a few cores. Building a fresh database in each test took
// longer than the 5 s default test timeout under that load (issue #276). So
// migrate once, in a hook with room to spare, and give each test a clone.
const MIGRATE_TIMEOUT_MS = 120_000;

let base: PGlite;
let db: PGlite | undefined;

beforeAll(async () => {
  base = await createMigratedDb();
}, MIGRATE_TIMEOUT_MS);

afterAll(async () => {
  await base?.close();
});

afterEach(async () => {
  await db?.close();
  db = undefined;
});

/** A fresh, isolated copy of the migrated database. */
async function freshDb(): Promise<PGlite> {
  db = (await base.clone()) as PGlite;
  return db;
}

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
  const conn = await freshDb();
  if (options.platform) await conn.exec(PLATFORM_SHAPE);
  await conn.exec(await readFile(seedFile, 'utf8'));
  return conn;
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
    ]);
    const identities = await conn.query<{ n: number }>(
      'select count(*)::int as n from auth.identities',
    );
    expect(identities.rows[0]?.n).toBe(2);
  });

  it('adds nothing a second time', async () => {
    const conn = await seeded({ platform: true });
    await conn.exec(await readFile(seedFile, 'utf8'));
    const counts = await conn.query<{ users: number; recipes: number }>(
      `select (select count(*)::int from auth.users) as users,
              (select count(*)::int from recipes) as recipes`,
    );
    expect(counts.rows[0]).toEqual({ users: 2, recipes: 3 });
  });

  it.each([
    ['with no member row', false, 0],
    ['with a member row', true, 1],
  ])('handles the old e2e-groceries account %s', async (_name, hasMember, expected) => {
    const conn = await freshDb();
    await conn.exec(PLATFORM_SHAPE);
    await conn.exec(`insert into auth.users (id, email)
      values ('00000000-0000-4000-8000-0000000e2e03', 'e2e-groceries@example.test')`);
    if (hasMember) {
      await conn.exec(`insert into members (user_id, role, display_name)
        values ('00000000-0000-4000-8000-0000000e2e03', 'editor', 'Kept')`);
    }
    await conn.exec(await readFile(seedFile, 'utf8'));
    const old = await conn.query<{ n: number }>(
      `select count(*)::int as n from auth.users where email = 'e2e-groceries@example.test'`,
    );
    expect(old.rows[0]?.n).toBe(expected);
  });

  it('adds no people to a database that already has one', async () => {
    const conn = await freshDb();
    await conn.exec(PLATFORM_SHAPE);
    await conn.exec(NON_SEED_USER);
    await conn.exec(await readFile(seedFile, 'utf8'));
    expect(await count(conn, 'members')).toBe(0);
  });

  it('inserts nothing when a non-seed user exists and recipes is empty', async () => {
    const conn = await freshDb();
    await conn.exec(PLATFORM_SHAPE);
    await conn.exec(NON_SEED_USER);
    await conn.exec('delete from household_settings');
    await conn.exec(await readFile(seedFile, 'utf8'));
    expect(await count(conn, 'auth.users')).toBe(1);
    expect(await count(conn, 'members')).toBe(0);
    expect(await count(conn, 'recipes')).toBe(0);
    expect(await count(conn, 'recipe_ingredients')).toBe(0);
    expect(await count(conn, 'household_settings')).toBe(0);
  });
});
