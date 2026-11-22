import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const CHECK_VIOLATION = '23514';
const INSUFFICIENT_PRIVILEGE = '42501';

// Random ids, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  recipe: '00000000-0000-4000-8000-0000000000c1',
  other: '00000000-0000-4000-8000-0000000000c2',
};

const HASH = 'a'.repeat(64);
const PATH = `${ids.recipe}/${HASH}.webp`;
const THUMB = `${ids.recipe}/${HASH}-thumb.webp`;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.outsider]) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes cascade');
  await db.exec('delete from storage.objects');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(
    `insert into public.recipes (id, title, source_name) values ($1, 'Soup', null), ($2, 'Stew', null)`,
    [ids.recipe, ids.other],
  );
});

afterAll(async () => {
  await db.close();
});

async function errorOf(run: () => Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await run();
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      return error as { code: string; message: string };
    }
    throw error;
  }
  throw new Error('expected the statement to fail');
}

/** Put a file row in the bucket as the database owner, for read and delete tests. */
async function seedObject(name: string): Promise<void> {
  await db.query(`insert into storage.objects (bucket_id, name) values ('recipe-images', $1)`, [
    name,
  ]);
}

async function countAs(actor: Actor): Promise<number> {
  const { rows } = await queryAs<{ n: number }>(
    db,
    actor,
    `select count(*)::int as n from storage.objects where bucket_id = 'recipe-images'`,
  );
  return rows[0]!.n;
}

describe('the bucket', () => {
  it('is private, limited to 5 MiB, and limited to the three image types', async () => {
    const { rows } = await db.query<{
      public: boolean;
      file_size_limit: string;
      allowed_mime_types: string[];
    }>(
      `select public, file_size_limit::text, allowed_mime_types from storage.buckets where id = 'recipe-images'`,
    );
    expect(rows).toEqual([
      {
        public: false,
        file_size_limit: '5242880',
        allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
      },
    ]);
  });
});

describe('storage policies', () => {
  const readers: Array<[string, Actor, number]> = [
    ['admin', user(ids.admin), 1],
    ['editor', user(ids.editor), 1],
    ['a signed-in user who is not a member', user(ids.outsider), 0],
    ['anon', anon, 0],
  ];

  it.each(readers)('read: %s sees %i file(s)', async (_name, actor, expected) => {
    await seedObject(PATH);
    expect(await countAs(actor)).toBe(expected);
  });

  const writers: Array<[string, Actor, boolean]> = [
    ['admin', user(ids.admin), true],
    ['editor', user(ids.editor), true],
    ['a signed-in user who is not a member', user(ids.outsider), false],
    ['anon', anon, false],
  ];

  it.each(writers)('add: %s may add a file: %s', async (_name, actor, allowed) => {
    const run = () =>
      queryAs(
        db,
        actor,
        `insert into storage.objects (bucket_id, name) values ('recipe-images', $1)`,
        [PATH],
      );
    if (allowed) {
      await run();
      expect(await countAs(user(ids.admin))).toBe(1);
    } else {
      const error = await errorOf(run);
      expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it.each(writers)('delete: %s may delete a file: %s', async (_name, actor, allowed) => {
    await seedObject(PATH);
    await queryAs(db, actor, `delete from storage.objects where bucket_id = 'recipe-images'`).catch(
      () => undefined,
    );
    expect(await countAs(user(ids.admin))).toBe(allowed ? 0 : 1);
  });

  it('has no update policy: nobody changes a file in place', async () => {
    await seedObject(PATH);
    for (const actor of [user(ids.admin), user(ids.editor), anon]) {
      const { affectedRows } = await queryAs(
        db,
        actor,
        `update storage.objects set name = 'x' where bucket_id = 'recipe-images'`,
      ).then(
        (result) => ({ affectedRows: result.affectedRows ?? 0 }),
        () => ({ affectedRows: 0 }),
      );
      expect(affectedRows).toBe(0);
    }
  });

  it('gives no access to another bucket', async () => {
    await db.query(`insert into storage.buckets (id, name) values ('other', 'other')`);
    await db.query(`insert into storage.objects (bucket_id, name) values ('other', 'file')`);
    const { rows } = await queryAs<{ n: number }>(
      db,
      user(ids.admin),
      `select count(*)::int as n from storage.objects where bucket_id = 'other'`,
    );
    expect(rows[0]!.n).toBe(0);
    const error = await errorOf(() =>
      queryAs(
        db,
        user(ids.admin),
        `insert into storage.objects (bucket_id, name) values ('other', 'x')`,
      ),
    );
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('lists exactly three policies, none for anon or service_role', async () => {
    const { rows } = await db.query<{ policyname: string; roles: string }>(
      `select policyname, roles::text from pg_policies
       where schemaname = 'storage' and tablename = 'objects' order by policyname`,
    );
    expect(rows).toEqual([
      { policyname: 'recipe_images_delete_admin_editor', roles: '{authenticated}' },
      { policyname: 'recipe_images_insert_admin_editor', roles: '{authenticated}' },
      { policyname: 'recipe_images_select_admin_editor', roles: '{authenticated}' },
    ]);
  });
});

describe('recipes.image_path', () => {
  const accepted: Array<[string, string | null]> = [
    ['no picture', null],
    ["the recipe's own folder, webp", PATH],
    ["the recipe's own folder, jpg", `${ids.recipe}/${'b'.repeat(16)}.jpg`],
  ];

  it.each(accepted)('accepts %s', async (_name, path) => {
    await db.query('update public.recipes set image_path = $1 where id = $2', [path, ids.recipe]);
    const { rows } = await db.query<{ image_path: string | null }>(
      'select image_path from public.recipes where id = $1',
      [ids.recipe],
    );
    expect(rows[0]!.image_path).toBe(path);
  });

  const refused: Array<[string, string]> = [
    ["another recipe's folder", `${ids.other}/${HASH}.webp`],
    ['a path with no folder', `${HASH}.webp`],
    ['a path that climbs out', `${ids.recipe}/../${HASH}.webp`],
    ['an unknown extension', `${ids.recipe}/${HASH}.gif`],
    ['a short hash', `${ids.recipe}/abc.webp`],
    ['a thumbnail path', THUMB],
    ['an address', `https://example.com/${HASH}.webp`],
    ['an empty string', ''],
  ];

  it.each(refused)('refuses %s', async (_name, path) => {
    const error = await errorOf(() =>
      db.query('update public.recipes set image_path = $1 where id = $2', [path, ids.recipe]),
    );
    expect(error.code).toBe(CHECK_VIOLATION);
  });

  it('shows in the list view for a member and not for anon', async () => {
    await db.query('update public.recipes set image_path = $1 where id = $2', [PATH, ids.recipe]);
    const { rows } = await queryAs<{ image_path: string | null }>(
      db,
      user(ids.editor),
      'select image_path from public.recipe_list where id = $1',
      [ids.recipe],
    );
    expect(rows).toEqual([{ image_path: PATH }]);
    const error = await errorOf(() =>
      queryAs(db, anon, 'select image_path from public.recipe_list'),
    );
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('is not readable by anon from the table', async () => {
    const error = await errorOf(() => queryAs(db, anon, 'select image_path from public.recipes'));
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('lets service_role bypass policies, as on every table', async () => {
    await seedObject(PATH);
    expect(await countAs(service)).toBe(1);
  });
});
