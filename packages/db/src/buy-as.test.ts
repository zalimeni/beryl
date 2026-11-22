import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { BUY_AS_STARTER } from '@beryl/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsDir } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';
import { supabaseShimSql } from './supabase-shim';

const MIGRATION_A = '20261122013000_grocery_buy_as.sql';
const MIGRATION_B = '20261122013001_grocery_buy_as_starter.sql';
const INSUFFICIENT_PRIVILEGE = '42501';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};

let db: PGlite;
let sqlB: string;

async function kindOf(name: string): Promise<string | null> {
  const { rows } = await db.query<{ buy_as: string | null }>(
    'select buy_as::text from public.canonical_ingredients where name = $1',
    [name],
  );
  return rows[0]!.buy_as;
}

async function snapshot(): Promise<string> {
  const { rows } = await db.query(
    'select id, name, buy_as::text, updated_at from public.canonical_ingredients order by id',
  );
  return JSON.stringify(rows);
}

// Migration B is held back so a test can set a value first, as a person
// could before B reaches their database.
beforeAll(async () => {
  db = new PGlite();
  await db.exec(supabaseShimSql);
  const files = (await readdir(migrationsDir)).filter((n) => n.endsWith('.sql')).sort();
  expect(files.indexOf(MIGRATION_B)).toBe(files.indexOf(MIGRATION_A) + 1);
  for (const file of files.filter((n) => n !== MIGRATION_B)) {
    await db.exec(await readFile(join(migrationsDir, file), 'utf8'));
  }
  sqlB = await readFile(join(migrationsDir, MIGRATION_B), 'utf8');
  for (const id of Object.values(ids)) await createAuthUser(db, id);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  // A person's choice made before B, and a row B does not know.
  await db.exec(`
    update public.canonical_ingredients set buy_as = 'measured' where name = 'salt';
    insert into public.canonical_ingredients (name) values ('my own thing');
  `);
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe('buy-as column (migration A)', () => {
  it('is null on every row before the starter values', async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from public.canonical_ingredients where buy_as is not null`,
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('is an enum of pantry, whole, and measured', async () => {
    const { rows } = await db.query<{ labels: string[] }>(
      `select array_agg(enumlabel::text order by enumsortorder) as labels
       from pg_enum where enumtypid = 'public.grocery_buy_as'::regtype`,
    );
    expect(rows[0]!.labels).toEqual(['pantry', 'whole', 'measured']);
  });

  it('rejects a kind outside the enum', async () => {
    await expect(
      db.query(`update public.canonical_ingredients set buy_as = 'fridge' where name = 'milk'`),
    ).rejects.toThrow(/invalid input value for enum/);
  });
});

describe('starter values (migration B)', () => {
  it('sets the starter kinds and keeps a value a person set', async () => {
    await db.exec(sqlB);
    expect(await kindOf('milk')).toBe('whole');
    expect(await kindOf('egg')).toBe('whole');
    expect(await kindOf('cilantro')).toBe('measured');
    expect(await kindOf('cumin')).toBe('pantry');
    expect(await kindOf('salt')).toBe('measured');
    expect(await kindOf('my own thing')).toBeNull();
  });

  it('finds coriander through its alias, as the leaf', async () => {
    const { rows } = await db.query<{ buy_as: string }>(
      `select ci.buy_as::text from public.ingredient_aliases ia
       join public.canonical_ingredients ci on ci.id = ia.canonical_ingredient_id
       where ia.alias = 'coriander'`,
    );
    expect(rows[0]!.buy_as).toBe('measured');
  });

  it('leaves the food group other null', async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from public.canonical_ingredients
       where food_group = 'other' and buy_as is not null`,
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('sets a kind on every listed name', async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from public.canonical_ingredients where buy_as is not null`,
    );
    expect(rows[0]!.n).toBe(BUY_AS_STARTER.length);
  });

  it('applies a second time and changes nothing', async () => {
    const before = await snapshot();
    await db.exec(sqlB);
    expect(await snapshot()).toBe(before);
  });
});

describe('who can reach buy_as', () => {
  it('lets an editor update it', async () => {
    const result = await queryAs(
      db,
      user(ids.editor),
      `update public.canonical_ingredients set buy_as = 'pantry' where name = 'my own thing'`,
    );
    expect(result.affectedRows).toBe(1);
    expect(await kindOf('my own thing')).toBe('pantry');
  });

  it('lets an editor clear it back to not sure', async () => {
    await queryAs(
      db,
      user(ids.editor),
      `update public.canonical_ingredients set buy_as = null where name = 'my own thing'`,
    );
    expect(await kindOf('my own thing')).toBeNull();
  });

  it('shows a person who is not a member no rows', async () => {
    const { rows } = await queryAs<{ n: number }>(
      db,
      user(ids.outsider),
      'select count(*)::int as n from public.canonical_ingredients',
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('stops a person who is not a member updating it', async () => {
    const result = await queryAs(
      db,
      user(ids.outsider),
      `update public.canonical_ingredients set buy_as = 'whole' where name = 'milk'`,
    );
    expect(result.affectedRows).toBe(0);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('gives %s no privilege on the column', async (_label, actor) => {
    await expect(
      queryAs(db, actor, 'select buy_as from public.canonical_ingredients'),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    await expect(
      queryAs(db, actor, `update public.canonical_ingredients set buy_as = 'whole'`),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});
