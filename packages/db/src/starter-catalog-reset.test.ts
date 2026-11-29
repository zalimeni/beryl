import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261129202000_starter_catalog.sql (issue #397): the starter
// tables and the catalog option of reset_household_data(boolean).

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
};

let db: PGlite;

interface CatalogRow {
  name: string;
  food_group: string;
  shelf_life_class: string;
  grams_per_unit: unknown;
  buy_as: string | null;
  aliases: string[];
}

const CATALOG_SQL = `
  select ci.name, ci.food_group::text, ci.shelf_life_class::text, ci.grams_per_unit, ci.buy_as::text,
    coalesce((select array_agg(ia.alias order by ia.alias) from public.ingredient_aliases ia
              where ia.canonical_ingredient_id = ci.id), '{}') as aliases
  from public.canonical_ingredients ci order by ci.name`;

const STARTER_SQL = `
  select s.name, s.food_group::text, s.shelf_life_class::text, s.grams_per_unit, s.buy_as::text,
    coalesce((select array_agg(sa.alias order by sa.alias) from public.starter_aliases sa
              where sa.ingredient_name = s.name), '{}') as aliases
  from public.starter_catalog s order by s.name`;

const catalog = async () => (await db.query<CatalogRow>(CATALOG_SQL)).rows;
const starter = async () => (await db.query<CatalogRow>(STARTER_SQL)).rows;

let fresh: CatalogRow[];

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor]) await createAuthUser(db, id);
  fresh = await catalog();
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.exec('truncate public.members, public.preferences cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  // Back to a fresh catalog: no preference holds an ingredient, then reset.
  await db.exec('truncate public.preferences');
  await queryAs(db, user(ids.admin), 'select public.reset_household_data(true)');
});

const reset = (actor: Actor, catalogToo: boolean) =>
  queryAs<{ r: Record<string, number> }>(db, actor, 'select public.reset_household_data($1) as r', [
    catalogToo,
  ]);

describe('the starter tables', () => {
  it('equal the catalog a fresh database has, aliases included', async () => {
    expect(fresh.length).toBeGreaterThan(600);
    expect(await starter()).toEqual(fresh);
  });

  it.each([
    ['anon', anon],
    ['authenticated', user(ids.admin)],
    ['service_role', service],
  ])('are closed to %s', async (_name, actor) => {
    for (const table of ['starter_catalog', 'starter_aliases']) {
      await expect(queryAs(db, actor, `select * from public.${table}`)).rejects.toMatchObject({
        code: '42501',
      });
    }
    await expect(
      queryAs(db, actor, `delete from public.starter_catalog where true`),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('have row-level security on', async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class
       where oid in ('public.starter_catalog'::regclass, 'public.starter_aliases'::regclass)`,
    );
    expect(rows).toEqual([{ relrowsecurity: true }, { relrowsecurity: true }]);
  });
});

describe('reset with the catalog option', () => {
  /** Make the catalog differ from the starter list in every way the rule covers. */
  async function dirty() {
    await db.exec(`
      insert into public.canonical_ingredients (name) values ('house sauce'), ('kept sauce');
      insert into public.ingredient_aliases (canonical_ingredient_id, alias)
        select id, 'hs' from public.canonical_ingredients where name = 'house sauce';
      -- A kept ingredient: one alias of its own, and one that clashes with a starter alias.
      insert into public.ingredient_aliases (canonical_ingredient_id, alias)
        select id, 'my sauce' from public.canonical_ingredients where name = 'kept sauce';
      delete from public.ingredient_aliases where alias = 'courgette';
      insert into public.ingredient_aliases (canonical_ingredient_id, alias)
        select id, 'courgette' from public.canonical_ingredients where name = 'kept sauce';
      insert into public.preferences (rule_text, canonical_ingredient_id, rule_type)
        select 'less of it', id, 'reduce' from public.canonical_ingredients where name = 'kept sauce';
      -- A household alias on a starter ingredient, an edited starter row, a deleted one.
      insert into public.ingredient_aliases (canonical_ingredient_id, alias)
        select id, 'my onion' from public.canonical_ingredients where name = 'onion';
      update public.canonical_ingredients set food_group = 'other', buy_as = null,
        stock_lasts = 'fast' where name = 'salt';
      delete from public.canonical_ingredients where name = 'cumin';
    `);
  }

  it('makes the catalog equal the starter list, keeping what a preference uses', async () => {
    await dirty();
    const { rows } = await reset(user(ids.admin), true);
    expect(rows[0]!.r).toMatchObject({ catalog_removed: 1, catalog_restored: 1 });
    const after = await catalog();
    const kept = after.filter((row) => !fresh.some((f) => f.name === row.name));
    expect(kept).toEqual([expect.objectContaining({ name: 'kept sauce', aliases: ['my sauce'] })]);
    expect(after.filter((row) => row.name !== 'kept sauce')).toEqual(fresh);
  });

  it('with a clash, the starter alias wins', async () => {
    await dirty();
    await reset(user(ids.admin), true);
    const { rows } = await db.query(
      `select ci.name from public.ingredient_aliases ia
       join public.canonical_ingredients ci on ci.id = ia.canonical_ingredient_id
       where ia.alias = 'courgette'`,
    );
    expect(rows).toEqual([{ name: 'zucchini' }]);
  });

  it('keeps the preference pointing at its ingredient', async () => {
    await dirty();
    await reset(user(ids.admin), true);
    const { rows } = await db.query(
      `select ci.name, p.rule_type from public.preferences p
       join public.canonical_ingredients ci on ci.id = p.canonical_ingredient_id`,
    );
    expect(rows).toEqual([{ name: 'kept sauce', rule_type: 'reduce' }]);
  });

  it('is a no-op on a clean catalog, and safe twice', async () => {
    const first = await reset(user(ids.admin), true);
    expect(first.rows[0]!.r).toMatchObject({ catalog_removed: 0, catalog_restored: 0 });
    await reset(user(ids.admin), true);
    expect(await catalog()).toEqual(fresh);
  });

  it('leaves the catalog alone without the option, and with no argument', async () => {
    await dirty();
    const before = await catalog();
    const { rows } = await reset(user(ids.admin), false);
    expect(rows[0]!.r).not.toHaveProperty('catalog_removed');
    await queryAs(db, user(ids.admin), 'select public.reset_household_data()');
    const after = await catalog();
    expect(after.map((r) => r.name)).toEqual(before.map((r) => r.name));
  });

  it.each([
    ['an editor', user(ids.editor)],
    ['anon', anon],
    ['service_role', service],
  ])('refuses %s and changes nothing', async (_name, actor) => {
    await dirty();
    const before = await catalog();
    await expect(reset(actor, true)).rejects.toMatchObject({ code: '42501' });
    expect(await catalog()).toEqual(before);
  });
});
