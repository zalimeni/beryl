import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the catalog cleanup page (issue #378, part 2): the usage view and
// the delete that refuses a used entry. Names are neutral inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const NOT_FOUND = 'P0002';
const IN_USE = '55006';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const ing = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;
const recipe = '10000000-0000-4000-8000-000000000001';

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`truncate public.members, public.recipes, public.canonical_ingredients,
    public.preferences, public.grocery_queue, public.grocery_purchases cascade`);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  for (let n = 1; n <= 6; n++) {
    await db.query(`insert into public.canonical_ingredients (id, name) values ($1, $2)`, [
      ing(n),
      `entry ${n}`,
    ]);
  }
  await db.query(`insert into public.recipes (id, title) values ($1, 'A recipe')`, [recipe]);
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
const remove = (actor: Actor, n: number) =>
  code(actor, `select public.delete_unused_catalog_entry($1)`, [ing(n)]);
const exists = async (n: number) =>
  (await db.query(`select 1 from public.canonical_ingredients where id = $1`, [ing(n)])).rows
    .length === 1;

/** One way of using entry n, by name. */
const USES: Record<string, (n: number) => Promise<unknown>> = {
  'a recipe line': (n) =>
    db.query(
      `insert into public.recipe_ingredients (recipe_id, position, original_text, canonical_ingredient_id)
       values ($1, 0, 'x', $2)`,
      [recipe, ing(n)],
    ),
  'an alias it owns': (n) =>
    db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'other word')`,
      [ing(n)],
    ),
  'a preference': (n) =>
    db.query(
      `insert into public.preferences (rule_text, canonical_ingredient_id) values ('x', $1)`,
      [ing(n)],
    ),
  'a grocery queue row': (n) =>
    db.query(`insert into public.grocery_queue (title, canonical_ingredient_id) values ('x', $1)`, [
      ing(n),
    ]),
  'a purchase': (n) =>
    db.query(
      `insert into public.grocery_purchases (item_key, title, completed_at, completed_at_source, canonical_ingredient_id)
       values ('k', 'x', now(), 'observed', $1)`,
      [ing(n)],
    ),
};

describe('catalog_usage', () => {
  it.each(Object.keys(USES))('marks an entry used by %s', async (use) => {
    await USES[use]!(1);
    const rows = await q(
      actors.admin,
      `select ingredient_id, unused from public.catalog_usage order by ingredient_id`,
    );
    expect(rows).toHaveLength(6);
    expect(rows.filter((row) => row.unused === false).map((row) => row.ingredient_id)).toEqual([
      ing(1),
    ]);
  });

  it('counts recipe lines and distinct recipes', async () => {
    await USES['a recipe line']!(1);
    await db.query(
      `insert into public.recipe_ingredients (recipe_id, position, original_text, canonical_ingredient_id)
       values ($1, 1, 'y', $2)`,
      [recipe, ing(1)],
    );
    const [row] = await q(
      actors.editor,
      `select recipe_lines, recipes from public.catalog_usage where ingredient_id = $1`,
      [ing(1)],
    );
    expect(row).toEqual({ recipe_lines: 2, recipes: 1 });
  });

  it('is closed to anon and service_role', async () => {
    expect(await code(anon, `select * from public.catalog_usage`)).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await code(service, `select * from public.catalog_usage`)).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('delete_unused_catalog_entry', () => {
  it.each(['admin', 'editor'] as const)('lets %s delete an unused entry', async (name) => {
    expect(await remove(actors[name], 1)).toBe('ok');
    expect(await exists(1)).toBe(false);
    expect(await exists(2)).toBe(true);
  });

  it.each(Object.keys(USES))('refuses an entry used by %s', async (use) => {
    await USES[use]!(1);
    expect(await remove(actors.admin, 1)).toBe(IN_USE);
    expect(await exists(1)).toBe(true);
  });

  it('leaves a recipe line pointing at its ingredient when refused', async () => {
    await USES['a recipe line']!(1);
    await remove(actors.admin, 1);
    const rows = await db.query(
      `select canonical_ingredient_id from public.recipe_ingredients where recipe_id = $1`,
      [recipe],
    );
    expect(rows.rows).toEqual([{ canonical_ingredient_id: ing(1) }]);
  });

  it('refuses a missing entry', async () => {
    expect(await remove(actors.admin, 9)).toBe(NOT_FOUND);
  });

  it.each([
    ['a person with no role', actors.outsider],
    ['anon', anon],
    ['service_role', service],
  ] as const)('refuses %s', async (_name, actor) => {
    expect(await remove(actor, 1)).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await exists(1)).toBe(true);
  });

  it('agrees with the view: every unused entry deletes, every used one is refused', async () => {
    await USES['a recipe line']!(1);
    await USES['a purchase']!(2);
    const view = await q(actors.admin, `select ingredient_id, unused from public.catalog_usage`);
    for (const row of view) {
      const n = [1, 2, 3, 4, 5, 6].find((i) => ing(i) === row.ingredient_id)!;
      expect(await remove(actors.admin, n)).toBe(row.unused ? 'ok' : IN_USE);
    }
  });
});
