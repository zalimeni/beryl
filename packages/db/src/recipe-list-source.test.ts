import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, user } from './rls';

// recipe_list.created_at and recipe_list.source_kind (issue #514).

const adminId = '00000000-0000-4000-8000-00000000000a';
const admin = user(adminId);
const editorId = '00000000-0000-4000-8000-00000000000e';
const outsiderId = '00000000-0000-4000-8000-000000000000';
const editor = user(editorId);
const outsider = user(outsiderId);
const r = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
const run = (n: number) => `90000000-0000-4000-8000-00000000000${n}`;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [adminId, editorId, outsiderId]) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.import_runs cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [adminId, editorId],
  );
});

afterAll(async () => {
  await db.close();
});

async function addRecipe(n: number, sourceUrl: string | null = null) {
  await db.query(`insert into public.recipes (id, title, source_url) values ($1, $2, $3)`, [
    r(n),
    `Recipe ${n}`,
    sourceUrl,
  ]);
}

async function addSourceRow(n: number, kind: string) {
  await db.query(
    `insert into public.recipe_sources (recipe_id, source_kind, content) values ($1, $2, 'x')`,
    [r(n), kind],
  );
}

async function addRun(n: number, recipe: number, source: string) {
  await db.query(`insert into public.import_runs (id, source) values ($1, $2)`, [run(n), source]);
  await db.query(
    `insert into public.import_run_recipes (run_id, recipe_id, kind, last_run_id)
     values ($1, $2, 'created', $1)`,
    [run(n), r(recipe)],
  );
}

async function kinds(): Promise<Record<string, string | null>> {
  const { rows } = await queryAs<{ id: string; source_kind: string | null }>(
    db,
    admin,
    'select id, source_kind from public.recipe_list',
  );
  return Object.fromEntries(rows.map((row) => [row.id, row.source_kind]));
}

describe('recipe_list.source_kind', () => {
  it.each(['link', 'paprika', 'instagram', 'shared'])(
    'uses the recipe_sources row: %s',
    async (kind) => {
      await addRecipe(1);
      await addSourceRow(1, kind);
      expect((await kinds())[r(1)]).toBe(kind);
    },
  );

  it('uses the source row before the run and the address', async () => {
    await addRecipe(1, 'https://example.com/a');
    await addSourceRow(1, 'instagram');
    await addRun(1, 1, 'paprika');
    expect((await kinds())[r(1)]).toBe('instagram');
  });

  it('uses the creating run when there is no source row', async () => {
    await addRecipe(1, 'https://example.com/a');
    await addRun(1, 1, 'shared');
    expect((await kinds())[r(1)]).toBe('shared');
  });

  it('is link when only a web address is set', async () => {
    await addRecipe(1, 'https://example.com/a');
    expect((await kinds())[r(1)]).toBe('link');
  });

  it('is null for a recipe added by hand, and for a blank address', async () => {
    await addRecipe(1);
    await addRecipe(2, '   ');
    const result = await kinds();
    expect(result[r(1)]).toBeNull();
    expect(result[r(2)]).toBeNull();
  });
});

describe('recipe_list.created_at', () => {
  it('is the recipe created_at', async () => {
    await db.query(
      `insert into public.recipes (id, title, created_at) values ($1, 'Old', '2026-01-02T03:04:05Z')`,
      [r(1)],
    );
    const { rows } = await queryAs<{ iso: string }>(
      db,
      admin,
      `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') as iso from public.recipe_list`,
    );
    expect(rows[0]!.iso).toBe('2026-01-02T03:04:05');
  });
});

describe('who can read the new columns', () => {
  const read = 'select id, created_at, source_kind from public.recipe_list';

  it('lets an editor read them', async () => {
    await addRecipe(1);
    await addSourceRow(1, 'paprika');
    const { rows } = await queryAs<{ source_kind: string | null }>(db, editor, read);
    expect(rows.map((row) => row.source_kind)).toEqual(['paprika']);
  });

  it('shows a signed-in non-member no recipes', async () => {
    await addRecipe(1);
    await addSourceRow(1, 'paprika');
    const { rows } = await queryAs(db, outsider, read);
    expect(rows).toEqual([]);
  });

  it('refuses anon', async () => {
    await addRecipe(1);
    await expect(queryAs(db, anon, read)).rejects.toMatchObject({ code: '42501' });
  });
});
