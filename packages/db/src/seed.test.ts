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

async function seeded(options: { platform: boolean }): Promise<PGlite> {
  db = await createMigratedDb();
  if (options.platform) await db.exec(PLATFORM_SHAPE);
  await db.exec(await readFile(seedFile, 'utf8'));
  return db;
}

describe('seed.sql', () => {
  it('adds recipes with ingredient lines and one settings row', async () => {
    const conn = await seeded({ platform: false });
    const recipes = await conn.query<{ n: number }>('select count(*)::int as n from recipes');
    const lines = await conn.query<{ n: number }>(
      'select count(*)::int as n from recipe_ingredients',
    );
    const settings = await conn.query<{ n: number }>(
      'select count(*)::int as n from household_settings',
    );
    expect(recipes.rows[0]?.n).toBe(3);
    expect(lines.rows[0]?.n).toBe(12);
    expect(settings.rows[0]?.n).toBe(1);
  });

  it('adds no people where auth.users has no password column', async () => {
    const conn = await seeded({ platform: false });
    const users = await conn.query<{ n: number }>('select count(*)::int as n from auth.users');
    expect(users.rows[0]?.n).toBe(0);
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
    await db.exec(
      `insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'someone@example.test')`,
    );
    await db.exec(await readFile(seedFile, 'utf8'));
    const members = await db.query<{ n: number }>('select count(*)::int as n from members');
    expect(members.rows[0]?.n).toBe(0);
  });
});
