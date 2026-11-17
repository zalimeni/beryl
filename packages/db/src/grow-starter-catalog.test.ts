import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { CATALOG_GROWTH_MIGRATIONS, parseStarterCatalogSql } from '@beryl/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigratedDb, migrationsDir } from './migrated-db';

const STARTER = '20261116170000_starter_ingredient_catalog.sql';
const GROWTH = '20261117020000_grow_starter_catalog.sql';

let db: PGlite;
let growthSql: string;
let added: { name: string; aliases: readonly string[] }[];
let starterNames: Set<string>;

beforeAll(async () => {
  const starter = parseStarterCatalogSql(await readFile(join(migrationsDir, STARTER), 'utf8'));
  growthSql = await readFile(join(migrationsDir, GROWTH), 'utf8');
  const merged = parseStarterCatalogSql(growthSql, starter);
  starterNames = new Set(starter.map((entry) => entry.name));
  added = merged.filter((entry) => !starterNames.has(entry.name));
  db = await createMigratedDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

async function owner(alias: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>(
    `select ci.name from public.ingredient_aliases ia
     join public.canonical_ingredients ci on ci.id = ia.canonical_ingredient_id
     where ia.alias = $1`,
    [alias],
  );
  return rows[0]?.name ?? null;
}

describe('grow starter catalog migration', () => {
  it('is listed for the tools that read the catalog', () => {
    expect(CATALOG_GROWTH_MIGRATIONS).toContain(`supabase/migrations/${GROWTH}`);
  });

  it('adds new ingredients in a database built from migrations', async () => {
    expect(added.length).toBeGreaterThanOrEqual(100);
    const { rows } = await db.query<{ n: number }>(
      'select count(*)::int as n from public.canonical_ingredients where name = any($1::text[])',
      [added.map((entry) => entry.name)],
    );
    expect(rows[0]!.n).toBe(added.length);
  });

  it.each([
    ['pepper', 'black pepper'],
    ['whole tomatoes', 'canned whole tomato'],
    ['chuck roast', 'beef chuck'],
    ['salt & pepper', 'salt and pepper'],
    ['toasted pumpkin seed oil', 'pumpkin seed oil'],
  ])('resolves alias %s to %s', async (alias, name) => {
    expect(await owner(alias)).toBe(name);
  });

  it('applies a second time without error and changes nothing', async () => {
    const count = async (table: string): Promise<number> =>
      (await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n;
    const before = [
      await count('public.canonical_ingredients'),
      await count('public.ingredient_aliases'),
    ];
    await db.exec(growthSql);
    expect([
      await count('public.canonical_ingredients'),
      await count('public.ingredient_aliases'),
    ]).toEqual(before);
  });

  it('never makes a name an alias or an alias point at two ingredients', async () => {
    const clash = await db.query(
      `select ia.alias from public.ingredient_aliases ia
       join public.canonical_ingredients ci on ci.name = ia.alias`,
    );
    expect(clash.rows).toEqual([]);
    const dup = await db.query(
      `select alias from public.ingredient_aliases
       group by alias having count(distinct canonical_ingredient_id) > 1`,
    );
    expect(dup.rows).toEqual([]);
  });

  it('keeps a person’s alias and ingredient where they were', async () => {
    const fresh = await createMigratedDb();
    try {
      await fresh.exec('truncate public.canonical_ingredients cascade');
      const { rows } = await fresh.query<{ id: string }>(
        `insert into public.canonical_ingredients (name, food_group, shelf_life_class, grams_per_unit)
         values ('house pepper', 'other', 'staple', '{}'), ('farro', 'other', 'staple', '{"cup":200}')
         returning id`,
      );
      await fresh.query(
        `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'pepper')`,
        [rows[0]!.id],
      );
      await fresh.exec(growthSql);
      const pepper = await fresh.query<{ name: string }>(
        `select ci.name from public.ingredient_aliases ia
         join public.canonical_ingredients ci on ci.id = ia.canonical_ingredient_id
         where ia.alias = 'pepper'`,
      );
      expect(pepper.rows).toEqual([{ name: 'house pepper' }]);
      const farro = await fresh.query(
        `select food_group, grams_per_unit from public.canonical_ingredients where name = 'farro'`,
      );
      expect(farro.rows).toEqual([{ food_group: 'other', grams_per_unit: { cup: 200 } }]);
    } finally {
      await fresh.close();
    }
  }, 60_000);

  it('adds no function, grant, policy or table', () => {
    const code = growthSql.replace(/^--.*$/gm, '');
    expect(code).not.toMatch(/\b(?:create|alter|drop|grant|revoke|update|delete|truncate)\b/i);
  });
});
