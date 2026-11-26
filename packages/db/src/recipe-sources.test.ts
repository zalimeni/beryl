import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the source data of imported recipes (issue #326): who may read
// and write it, the limits, and that undo and reset remove it. Titles and
// text are neutral inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const NOT_FOUND = 'P0002';
const OUT_OF_LIMITS = '22023';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const run1 = '90000000-0000-4000-8000-000000000001';
const device = '80000000-0000-4000-8000-000000000001';
const hash = 'a'.repeat(64);
const r = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;

const actors = { admin: user(ids.admin), editor: user(ids.editor), outsider: user(ids.outsider) };

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`truncate public.members, public.recipes, public.import_runs,
    public.grocery_devices cascade`);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(`insert into public.recipes (id, title) values ($1, 'One'), ($2, 'Two')`, [
    r(1),
    r(2),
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
const save = (actor: Actor, id: string, kind: string, url: string | null, content: string) =>
  code(actor, `select public.save_recipe_source($1, $2, $3, $4)`, [id, kind, url, content]);
const stored = async () =>
  (await db.query<Row>(`select * from public.recipe_sources order by recipe_id`)).rows;

describe('access', () => {
  it.each([
    ['admin', 1],
    ['editor', 1],
    ['outsider', 0],
  ] as const)('%s reads the source rows: %s', async (name, count) => {
    await save(actors.editor, r(1), 'link', 'https://example.com/a', 'Text');
    expect(await q(actors[name], 'select * from public.recipe_sources')).toHaveLength(count);
  });

  it('denies anon every right and service_role every table right', async () => {
    expect(await code(anon, 'select * from public.recipe_sources')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await code(service, 'select * from public.recipe_sources')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      await code(service, `insert into public.recipe_sources values ($1, 'link', null, 'x')`, [
        r(1),
      ]),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each([
    [
      'insert',
      `insert into public.recipe_sources (recipe_id, source_kind, content) values ('${r(1)}', 'link', 'x')`,
    ],
    ['update', `update public.recipe_sources set content = 'y'`],
    ['delete', `delete from public.recipe_sources`],
    ['truncate', `truncate public.recipe_sources`],
  ])('signed-in members cannot %s directly', async (_name, sql) => {
    await save(actors.editor, r(1), 'link', null, 'Text');
    expect(await code(actors.admin, sql)).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await code(actors.editor, sql)).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('save_recipe_source', () => {
  it.each(['admin', 'editor'] as const)('lets an %s store a source', async (name) => {
    expect(await save(actors[name], r(1), 'paprika', null, 'Name: Soup')).toBe('ok');
    expect(await stored()).toMatchObject([
      { recipe_id: r(1), source_kind: 'paprika', source_url: null, content: 'Name: Soup' },
    ]);
  });

  it('stores a blank address as null', async () => {
    expect(await save(actors.editor, r(1), 'instagram', '', 'Caption')).toBe('ok');
    expect(await stored()).toMatchObject([{ source_url: null }]);
  });

  it('refuses a signed-in non-member and anon', async () => {
    expect(await save(actors.outsider, r(1), 'link', null, 'x')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await save(anon, r(1), 'link', null, 'x')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await save(service, r(1), 'link', null, 'x')).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await stored()).toEqual([]);
  });

  it('replaces the row on a second save and moves captured_at', async () => {
    await save(actors.editor, r(1), 'link', 'https://example.com/a', 'Old');
    await db.query(`update public.recipe_sources set captured_at = now() - interval '1 day'`);
    await save(actors.editor, r(1), 'instagram', 'https://example.com/b', 'New');
    const rows = await stored();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source_kind: 'instagram', content: 'New' });
    const age = await db.query<{ fresh: boolean }>(
      `select captured_at > now() - interval '1 minute' as fresh from public.recipe_sources`,
    );
    expect(age.rows[0]!.fresh).toBe(true);
  });

  it.each<[string, string, string | null, string]>([
    ['an unknown kind', 'other', null, 'x'],
    ['empty content', 'link', null, ''],
    ['content over 100000 characters', 'link', null, 'a'.repeat(100_001)],
    ['an address that is not http', 'link', 'javascript:alert(1)', 'x'],
    ['an address over 2000 characters', 'link', `https://example.com/${'a'.repeat(2000)}`, 'x'],
  ])('refuses %s', async (_name, kind, url, content) => {
    expect(await save(actors.editor, r(1), kind, url, content)).toBe(OUT_OF_LIMITS);
    expect(await stored()).toEqual([]);
  });

  it('accepts content of exactly 100000 characters', async () => {
    expect(await save(actors.editor, r(1), 'link', null, 'a'.repeat(100_000))).toBe('ok');
  });

  it('refuses a recipe that does not exist', async () => {
    expect(await save(actors.editor, r(9), 'link', null, 'x')).toBe(NOT_FOUND);
  });
});

describe('recipes_save_source', () => {
  const insertDevice = () =>
    db.query(
      `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
       values ($1, 'Phone', $2, $3, 'recipes')`,
      [device, hash, ids.editor],
    );
  const call = (token: string, id: string, url: string | null, content: string) =>
    code(service, `select public.recipes_save_source($1, $2, $3, $4)`, [token, id, url, content]);

  it('stores a shared source for a new recipe, once', async () => {
    await insertDevice();
    expect(await call(hash, r(1), 'https://example.com/a', 'Shared text')).toBe('ok');
    expect(await call(hash, r(1), 'https://example.com/a', 'Other text')).toBe('ok');
    expect(await stored()).toMatchObject([
      { recipe_id: r(1), source_kind: 'shared', content: 'Shared text' },
    ]);
  });

  it('does nothing for an old recipe', async () => {
    await insertDevice();
    await db.query(`update public.recipes set created_at = now() - interval '1 day'`);
    expect(await call(hash, r(1), null, 'Shared text')).toBe('ok');
    expect(await stored()).toEqual([]);
  });

  it('refuses an unknown device, a sync device, and content outside the limits', async () => {
    await insertDevice();
    await db.query(`update public.grocery_devices set purpose = 'sync'`);
    expect(await call('b'.repeat(64), r(1), null, 'x')).toBe('28000');
    expect(await call(hash, r(1), null, 'x')).toBe('BR403');
    await db.query(`update public.grocery_devices set purpose = 'recipes'`);
    expect(await call(hash, r(1), null, '')).toBe(OUT_OF_LIMITS);
    expect(await call(hash, r(1), 'ftp://example.com', 'x')).toBe(OUT_OF_LIMITS);
    expect(await stored()).toEqual([]);
  });

  it('is closed to anon and signed-in users', async () => {
    const sql = `select public.recipes_save_source($1, $2, null, 'x')`;
    expect(await code(anon, sql, [hash, r(1)])).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await code(actors.admin, sql, [hash, r(1)])).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('removal', () => {
  it('deletes the source with its recipe', async () => {
    await save(actors.editor, r(1), 'link', null, 'Text');
    await db.query(`delete from public.recipes where id = $1`, [r(1)]);
    expect(await stored()).toEqual([]);
  });

  it('is removed by undo of an import run, and kept for recipes undo keeps', async () => {
    await q(actors.editor, `select public.record_import_batch($1, 'link', null, $2, '{}')`, [
      run1,
      [r(1), r(2)],
    ]);
    await save(actors.editor, r(1), 'link', null, 'One');
    await save(actors.editor, r(2), 'link', null, 'Two');
    // Recipe 2 was edited since, so undo keeps it, and its source with it.
    await db.query(
      `update public.recipes set reviewed_at = now() + interval '1 minute'
                    where id = $1`,
      [r(2)],
    );
    await q(actors.editor, `select public.undo_import_run($1)`, [run1]);
    expect(await stored()).toMatchObject([{ recipe_id: r(2), content: 'Two' }]);
  });

  it('is removed by undo when a changed recipe is ticked', async () => {
    await q(actors.editor, `select public.record_import_batch($1, 'link', null, $2, '{}')`, [
      run1,
      [r(1)],
    ]);
    await save(actors.editor, r(1), 'link', null, 'One');
    await db.query(`update public.recipes set reviewed_at = now() + interval '1 minute'`);
    await q(actors.editor, `select public.undo_import_run($1, $2)`, [run1, [r(1)]]);
    expect(await stored()).toEqual([]);
  });

  it('is removed by a reset of household data', async () => {
    await save(actors.editor, r(1), 'link', null, 'One');
    await save(actors.editor, r(2), 'paprika', null, 'Two');
    await q(actors.admin, `select public.reset_household_data()`);
    expect(await stored()).toEqual([]);
  });
});
