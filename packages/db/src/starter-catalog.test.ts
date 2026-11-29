import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { CATALOG_GROWTH_MIGRATIONS, parseStarterCatalogSql } from '@beryl/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigratedDb, migrationsDir } from './migrated-db';

const MIGRATION = '20261116170000_starter_ingredient_catalog.sql';

let db: PGlite;
let sql: string;
let expectedNames: number;
// A database built from migrations also holds every migration that grows the catalog.
let builtNames: number;
let builtAliases: number;

beforeAll(async () => {
  sql = await readFile(join(migrationsDir, MIGRATION), 'utf8');
  const catalog = parseStarterCatalogSql(sql);
  expectedNames = catalog.length;
  let built = catalog;
  for (const file of CATALOG_GROWTH_MIGRATIONS) {
    const growth = await readFile(join(migrationsDir, file.split('/').pop()!), 'utf8');
    built = parseStarterCatalogSql(growth, built);
  }
  builtNames = built.length;
  // Alias-only migrations (not in the growth list) add names to existing rows: the orange
  // pepper aliases of 20261129140000 (issue #439).
  const aliasOnlyRows = 4;
  builtAliases = built.reduce((sum, entry) => sum + entry.aliases.length, aliasOnlyRows);
  db = await createMigratedDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

async function count(table: string): Promise<number> {
  return (await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n;
}

async function aliasOwner(alias: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>(
    `select ci.name from public.ingredient_aliases ia
     join public.canonical_ingredients ci on ci.id = ia.canonical_ingredient_id
     where ia.alias = $1`,
    [alias],
  );
  return rows[0]?.name ?? null;
}

describe('starter catalog migration', () => {
  it('fills the catalog in a database built from migrations alone', async () => {
    expect(expectedNames).toBeGreaterThanOrEqual(400);
    expect(await count('public.canonical_ingredients')).toBe(builtNames);
    expect(await count('public.ingredient_aliases')).toBe(builtAliases);
    expect(await aliasOwner('courgette')).toBe('zucchini');
    expect(await aliasOwner('plain flour')).toBe('all-purpose flour');
  });

  it('applies a second time without error and changes nothing', async () => {
    const before = await db.query('select id, name, updated_at from public.canonical_ingredients');
    await db.exec(sql);
    expect(await count('public.canonical_ingredients')).toBe(builtNames);
    expect(await count('public.ingredient_aliases')).toBe(builtAliases);
    const after = await db.query('select id, name, updated_at from public.canonical_ingredients');
    expect(after.rows).toEqual(before.rows);
  });

  it('has no alias that equals a canonical name', async () => {
    const { rows } = await db.query(
      `select ia.alias from public.ingredient_aliases ia
       join public.canonical_ingredients ci on ci.name = ia.alias`,
    );
    expect(rows).toEqual([]);
  });

  it('has no alias that points at two ingredients', async () => {
    const { rows } = await db.query(
      `select alias from public.ingredient_aliases
       group by alias having count(distinct canonical_ingredient_id) > 1`,
    );
    expect(rows).toEqual([]);
  });

  it.each([
    ['canonical_ingredients', 'name'],
    ['ingredient_aliases', 'alias'],
  ])('stores every %s.%s in lowercase', async (table, column) => {
    const { rows } = await db.query(
      `select ${column} from public.${table} where ${column} <> lower(${column})`,
    );
    expect(rows).toEqual([]);
  });

  it('stores the old seed weights and leaves the rest empty', async () => {
    const { rows } = await db.query<{ name: string; grams_per_unit: unknown }>(
      `select name, grams_per_unit from public.canonical_ingredients
       where name in ('onion', 'zucchini')`,
    );
    expect(Object.fromEntries(rows.map((row) => [row.name, row.grams_per_unit]))).toEqual({
      onion: { each: 150, cup: 160 },
      zucchini: {},
    });
  });
});

describe('starter catalog migration on a database that already has rows', () => {
  let ids: Record<string, string>;

  beforeAll(async () => {
    await db.exec('truncate public.canonical_ingredients cascade');
    // Rows from the old seed file, and rows a person added.
    const { rows } = await db.query<{ id: string; name: string }>(
      `insert into public.canonical_ingredients (name, food_group, shelf_life_class, grams_per_unit)
       values
         ('onion', 'vegetable', 'long_life', '{"each": 150, "cup": 160}'),
         ('green onion', 'vegetable', 'perishable', '{"each": 15}'),
         ('courgette', 'other', 'perishable', '{}'),
         ('cilantro', 'other', 'staple', '{"bunch": 25}'),
         ('family pickle', 'condiment', 'long_life', '{}')
       returning id, name`,
    );
    ids = Object.fromEntries(rows.map((row) => [row.name, row.id]));
    await db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias)
       values ($1, 'scallion'), ($2, 'zucchini'), ($3, 'coriander'), ($3, 'cilantro leaf')`,
      [ids['green onion'], ids['courgette'], ids['family pickle']],
    );
    await db.exec(sql);
  });

  it('keeps every existing row as it was', async () => {
    const { rows } = await db.query<{ name: string; food_group: string; grams: unknown }>(
      `select name, food_group, grams_per_unit as grams from public.canonical_ingredients
       where id = any($1::uuid[]) order by name`,
      [Object.values(ids)],
    );
    expect(rows).toEqual([
      { name: 'cilantro', food_group: 'other', grams: { bunch: 25 } },
      { name: 'courgette', food_group: 'other', grams: {} },
      { name: 'family pickle', food_group: 'condiment', grams: {} },
      { name: 'green onion', food_group: 'vegetable', grams: { each: 15 } },
      { name: 'onion', food_group: 'vegetable', grams: { each: 150, cup: 160 } },
    ]);
  });

  it.each([
    ['scallion', 'green onion'],
    ['zucchini', 'courgette'],
    ['coriander', 'family pickle'],
    ['cilantro leaf', 'family pickle'],
    ['spring onion', 'green onion'],
    ['fresh cilantro', 'cilantro'],
    ['aubergine', 'eggplant'],
  ])('resolves alias %s to %s', async (alias, name) => {
    expect(await aliasOwner(alias)).toBe(name);
  });

  it('skips a name that is already an alias, and an alias that is already a name', async () => {
    const { rows } = await db.query(
      `select name from public.canonical_ingredients where name in ('zucchini')
       union all
       select alias from public.ingredient_aliases where alias in ('courgette')`,
    );
    expect(rows).toEqual([]);
  });

  it('adds the rest of the catalog', async () => {
    // Skipped: zucchini, which is a person's alias. Kept besides the
    // catalog: courgette and family pickle, which a person added.
    expect(await count('public.canonical_ingredients')).toBe(expectedNames - 1 + 2);
  });
});

describe('starter catalog migration as a role that is not a superuser', () => {
  it('applies as the owner of the catalog tables', async () => {
    const fresh = await createMigratedDb();
    try {
      await fresh.exec(`
        truncate public.canonical_ingredients cascade;
        create role catalog_owner nosuperuser nologin;
        grant usage on schema public to catalog_owner;
        alter table public.canonical_ingredients owner to catalog_owner;
        alter table public.ingredient_aliases owner to catalog_owner;
        set role catalog_owner;
      `);
      await fresh.exec(sql);
      await fresh.exec('reset role');
      const { rows } = await fresh.query<{ n: number }>(
        'select count(*)::int as n from public.canonical_ingredients',
      );
      expect(rows[0]!.n).toBe(expectedNames);
    } finally {
      await fresh.close();
    }
  }, 60_000);
});
