import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261129040000_grocery_basket.sql (issue #390): who may read and
// write the basket, the batch values, one row per recipe, and the cascade.

const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  recipeA: '90000000-0000-4000-8000-000000000001',
  recipeB: '90000000-0000-4000-8000-000000000002',
};

const actors = { admin: user(ids.admin), editor: user(ids.editor), outsider: user(ids.outsider) };

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids).slice(0, 3)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`truncate public.members, public.recipes, public.grocery_basket cascade`);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(`insert into public.recipes (id, title) values ($1, 'Chilli'), ($2, 'Dal')`, [
    ids.recipeA,
    ids.recipeB,
  ]);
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
const add = (actor: Actor, recipe = ids.recipeA, batch: number | null = null) =>
  batch === null
    ? code(actor, `insert into public.grocery_basket (recipe_id) values ($1)`, [recipe])
    : code(actor, `insert into public.grocery_basket (recipe_id, batch) values ($1, $2)`, [
        recipe,
        batch,
      ]);

describe('grocery_basket access', () => {
  it.each([
    ['admin', 'ok'],
    ['editor', 'ok'],
    ['outsider', INSUFFICIENT_PRIVILEGE],
  ] as const)('%s adding a recipe: %s', async (name, expected) => {
    expect(await add(actors[name])).toBe(expected);
  });

  it.each([
    ['admin', 1],
    ['editor', 1],
    ['outsider', 0],
  ] as const)('%s reads: %s row', async (name, count) => {
    await add(actors.editor);
    expect(await q(actors[name], 'select * from public.grocery_basket')).toHaveLength(count);
  });

  it.each([
    ['admin', 1],
    ['editor', 1],
    ['outsider', 0],
  ] as const)('%s removing an entry deletes %s row', async (name, deleted) => {
    await add(actors.editor);
    const rows = await q(
      actors[name],
      'delete from public.grocery_basket where recipe_id = $1 returning id',
      [ids.recipeA],
    ).catch(() => []);
    expect(rows).toHaveLength(deleted);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('%s holds no right to read or write', async (_name, actor) => {
    expect(await code(actor, 'select * from public.grocery_basket')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await add(actor)).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('records the caller and the time, and defaults the batch to 1', async () => {
    await add(actors.editor);
    const rows = await q(
      actors.admin,
      'select batch, added_by, added_at from public.grocery_basket',
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.batch)).toBe(1);
    expect(rows[0]).toMatchObject({ added_by: ids.editor });
    expect(rows[0]!.added_at).toBeInstanceOf(Date);
  });

  it.each([
    ['added_by', `'${ids.admin}'`],
    ['added_at', `'2020-01-01T00:00:00Z'`],
    ['id', `'30000000-0000-4000-8000-000000000001'`],
  ])('refuses an insert that sets %s', async (column, value) => {
    expect(
      await code(
        actors.editor,
        `insert into public.grocery_basket (recipe_id, ${column}) values ($1, ${value})`,
        [ids.recipeA],
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each([
    ['added_by', `'${ids.admin}'`],
    ['added_at', `now()`],
  ])('refuses an update that sets %s', async (column, value) => {
    await add(actors.editor);
    expect(await code(actors.editor, `update public.grocery_basket set ${column} = ${value}`)).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});

describe('grocery_basket rows', () => {
  it.each([0.5, 1, 2, 3, 4])('accepts a batch of %s', async (batch) => {
    expect(await add(actors.editor, ids.recipeA, batch)).toBe('ok');
  });

  it.each([0, 1.5, 5, -1])('refuses a batch of %s', async (batch) => {
    expect(await add(actors.editor, ids.recipeA, batch)).toBe(CHECK_VIOLATION);
  });

  it('holds one row for each recipe', async () => {
    await add(actors.editor);
    expect(await add(actors.admin)).toBe(UNIQUE_VIOLATION);
  });

  it('lets an add of a recipe already in the basket replace its batch (upsert)', async () => {
    await add(actors.editor, ids.recipeA, 1);
    const rows = await q(
      actors.admin,
      `insert into public.grocery_basket (recipe_id, batch) values ($1, 3)
       on conflict (recipe_id) do update
         set recipe_id = excluded.recipe_id, batch = excluded.batch
       returning batch`,
      [ids.recipeA],
    );
    expect(Number(rows[0]!.batch)).toBe(3);
    expect(await q(actors.admin, 'select * from public.grocery_basket')).toHaveLength(1);
  });

  it('needs a real recipe', async () => {
    expect(await add(actors.editor, '90000000-0000-4000-8000-0000000000ff')).toBe(
      FOREIGN_KEY_VIOLATION,
    );
  });

  it('goes when its recipe is deleted', async () => {
    await add(actors.editor, ids.recipeA);
    await add(actors.editor, ids.recipeB);
    await db.query('delete from public.recipes where id = $1', [ids.recipeA]);
    const rows = await q(actors.admin, 'select recipe_id from public.grocery_basket');
    expect(rows).toEqual([{ recipe_id: ids.recipeB }]);
  });
});
