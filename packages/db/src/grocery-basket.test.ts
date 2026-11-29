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
  await db.exec(
    `truncate public.members, public.recipes, public.grocery_basket, public.grocery_queue cascade`,
  );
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

const line = (recipeId: string, itemNorm = 'onion') =>
  JSON.stringify([
    {
      canonicalIngredientId: null,
      itemNorm,
      title: itemNorm,
      buyAs: 'measured',
      amountText: '3',
      amounts: [{ quantity: 3, unit: null }],
      recipeIds: [recipeId],
    },
  ]);

const SEND = `select public.grocery_basket_send($1::jsonb, $2::uuid[], $3::numeric[]) as r`;

async function basketRow(recipe: string, batch = 1): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.grocery_basket (recipe_id, batch) values ($1, $2) returning id`,
    [recipe, batch],
  );
  return rows[0]!.id;
}

const queued = async (): Promise<number> =>
  (await db.query<{ n: number }>(`select count(*)::int as n from public.grocery_queue`)).rows[0]!.n;
const inBasket = async (): Promise<number> =>
  (await db.query<{ n: number }>(`select count(*)::int as n from public.grocery_basket`)).rows[0]!
    .n;

describe('grocery_basket_send', () => {
  it('queues the lines and takes the rows out of the basket together', async () => {
    const a = await basketRow(ids.recipeA);
    const b = await basketRow(ids.recipeB, 2);
    const rows = await q(actors.editor, SEND, [line(ids.recipeA), [a, b], [1, 2]]);
    expect(rows[0]!.r).toMatchObject({ queued: 1 });
    expect(await queued()).toBe(1);
    expect(await inBasket()).toBe(0);
  });

  it('refuses a second send of the same rows, and queues nothing twice', async () => {
    const a = await basketRow(ids.recipeA);
    expect(await code(actors.editor, SEND, [line(ids.recipeA), [a], [1]])).toBe('ok');
    expect(await code(actors.admin, SEND, [line(ids.recipeA), [a], [1]])).toBe('P0001');
    expect(await queued()).toBe(1);
  });

  it('refuses when only some of the rows are still there, and keeps them', async () => {
    const a = await basketRow(ids.recipeA);
    const gone = '30000000-0000-4000-8000-0000000000ff';
    expect(await code(actors.editor, SEND, [line(ids.recipeA), [a, gone], [1, 1]])).toBe('P0001');
    expect(await queued()).toBe(0);
    expect(await inBasket()).toBe(1);
  });

  it('does not delete a row whose batch changed since the page loaded', async () => {
    const a = await basketRow(ids.recipeA, 1);
    await db.query(`update public.grocery_basket set batch = 3 where id = $1`, [a]);
    expect(await code(actors.editor, SEND, [line(ids.recipeA), [a], [1]])).toBe('P0001');
    expect(await queued()).toBe(0);
    const rows = await q(actors.admin, 'select batch from public.grocery_basket');
    expect(rows.map((r) => Number(r.batch))).toEqual([3]);
  });

  it('rolls the basket back when the send fails', async () => {
    const a = await basketRow(ids.recipeA);
    const bad = JSON.stringify([{ itemNorm: 'onion' }]);
    expect(await code(actors.editor, SEND, [bad, [a], [1]])).toBe('22023');
    expect(await queued()).toBe(0);
    expect(await inBasket()).toBe(1);
  });

  it.each([
    ['a repeated id', 'dup'],
    ['a null id', 'null'],
  ])('refuses %s, and keeps the basket', async (_name, kind) => {
    const a = await basketRow(ids.recipeA);
    const idsArg = kind === 'dup' ? [a, a] : [a, null];
    const result = await code(actors.editor, SEND, [line(ids.recipeA), idsArg, [1, 1]]);
    expect(['P0001', '22023']).toContain(result);
    expect(await queued()).toBe(0);
    expect(await inBasket()).toBe(1);
  });

  it.each([
    ['no rows', [[], []]],
    ['ids and batches of different lengths', [['30000000-0000-4000-8000-000000000001'], []]],
  ])('refuses %s', async (_name, [idsArg, batches]) => {
    expect(await code(actors.editor, SEND, [line(ids.recipeA), idsArg, batches])).toBe('22023');
  });

  it.each([
    ['a non-member', 'outsider', INSUFFICIENT_PRIVILEGE],
    ['anon', 'anon', INSUFFICIENT_PRIVILEGE],
    ['service_role', 'service', INSUFFICIENT_PRIVILEGE],
  ] as const)('is refused for %s, and the basket stays', async (_n, who, expected) => {
    const a = await basketRow(ids.recipeA);
    const actor = who === 'anon' ? anon : who === 'service' ? service : actors.outsider;
    const result = await code(actor, SEND, [line(ids.recipeA), [a], [1]]);
    expect([expected, 'P0001']).toContain(result);
    expect(await queued()).toBe(0);
    expect(await inBasket()).toBe(1);
  });
});

describe('the 50-recipe cap', () => {
  const fill = async (n: number) => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.recipes (title) select 'R' || g from generate_series(1, $1::int) g returning id`,
      [n],
    );
    for (const r of rows)
      await db.query(`insert into public.grocery_basket (recipe_id) values ($1)`, [r.id]);
    return rows;
  };

  it('refuses a 51st recipe, with a clear error', async () => {
    await fill(50);
    expect(await add(actors.editor, ids.recipeA)).toBe('P0001');
    expect(await inBasket()).toBe(50);
  });

  it('still lets a full basket change the batch of a recipe it holds', async () => {
    const rows = await fill(50);
    const upsert = await code(
      actors.editor,
      `insert into public.grocery_basket (recipe_id, batch) values ($1, 2)
       on conflict (recipe_id) do update set recipe_id = excluded.recipe_id, batch = excluded.batch`,
      [rows[0]!.id],
    );
    expect(upsert).toBe('ok');
  });
});
