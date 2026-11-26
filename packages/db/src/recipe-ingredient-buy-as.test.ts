import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_PARAMETER = '22023';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
});

afterAll(async () => {
  await db.close();
});

type Line = Record<string, unknown> & { original_text: string };

async function save(actor: Actor, recipe: Record<string, unknown>, lines: Line[]): Promise<string> {
  const result = await queryAs<{ id: string }>(
    db,
    actor,
    'select public.save_recipe($1::jsonb, $2::jsonb) as id',
    [JSON.stringify(recipe), JSON.stringify(lines)],
  );
  return result.rows[0]!.id;
}

async function kinds(recipeId: string): Promise<(string | null)[]> {
  const { rows } = await db.query<{ buy_as: string | null }>(
    'select buy_as::text from public.recipe_ingredients where recipe_id = $1 order by position',
    [recipeId],
  );
  return rows.map((r) => r.buy_as);
}

async function errorCode(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return (error as { code: string }).code;
  }
  throw new Error('expected an error');
}

describe('recipe_ingredients.buy_as', () => {
  it.each([
    ['admin', ids.admin],
    ['editor', ids.editor],
  ])('lets an %s set it and reads it back', async (_name, id) => {
    const recipeId = await save(user(id), { title: 'Aioli' }, [
      { original_text: '1 head garlic', buyAs: 'pantry' },
      { original_text: '2 lemons', buyAs: null },
      { original_text: '1 tsp salt' },
    ]);
    expect(await kinds(recipeId)).toEqual(['pantry', null, null]);
  });

  it.each(['pantry', 'whole', 'measured'])('stores the kind %s', async (kind) => {
    const recipeId = await save(user(ids.editor), { title: 'T' }, [
      { original_text: 'garlic', buyAs: kind },
    ]);
    expect(await kinds(recipeId)).toEqual([kind]);
  });

  it.each([
    ['an unknown kind', 'jar'],
    ['a number', 7],
    ['an object', { kind: 'pantry' }],
    ['an empty string', ''],
    ['wrong case', 'Pantry'],
  ])('refuses %s with 22023 and writes nothing', async (_name, value) => {
    const code = await errorCode(() =>
      save(user(ids.editor), { title: 'Bad' }, [{ original_text: 'garlic', buyAs: value }]),
    );
    expect(code).toBe(INVALID_PARAMETER);
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(0);
  });

  it('keeps an override across a re-save that sends no key', async () => {
    const recipeId = await save(user(ids.editor), { title: 'R' }, [
      { original_text: 'garlic', buyAs: 'pantry' },
      { original_text: 'onion' },
      { original_text: 'garlic', buyAs: 'whole' },
    ]);
    // An importer or the review step: no buyAs key on any line.
    await save(user(ids.editor), { id: recipeId, title: 'R' }, [
      { original_text: 'garlic' },
      { original_text: 'onion' },
      { original_text: 'garlic' },
    ]);
    expect(await kinds(recipeId)).toEqual(['pantry', null, 'whole']);
  });

  it('keeps the other overrides when one line is removed', async () => {
    const recipeId = await save(user(ids.editor), { title: 'R' }, [
      { original_text: 'garlic', buyAs: 'pantry' },
      { original_text: 'junk line' },
      { original_text: 'stock', buyAs: 'whole' },
    ]);
    await save(user(ids.editor), { id: recipeId, title: 'R' }, [
      { original_text: 'garlic', position: 0 },
      { original_text: 'stock', position: 1 },
    ]);
    expect(await kinds(recipeId)).toEqual(['pantry', 'whole']);
  });

  it('clears an override when the key is null, and replaces it when set', async () => {
    const recipeId = await save(user(ids.editor), { title: 'R' }, [
      { original_text: 'garlic', buyAs: 'pantry' },
      { original_text: 'stock', buyAs: 'whole' },
    ]);
    await save(user(ids.editor), { id: recipeId, title: 'R' }, [
      { original_text: 'garlic', buyAs: null },
      { original_text: 'stock', buyAs: 'measured' },
    ]);
    expect(await kinds(recipeId)).toEqual([null, 'measured']);
  });

  it('gives a line with new text no override when it sends no key', async () => {
    const recipeId = await save(user(ids.editor), { title: 'R' }, [
      { original_text: 'garlic', buyAs: 'pantry' },
    ]);
    await save(user(ids.editor), { id: recipeId, title: 'R' }, [
      { original_text: '2 cloves garlic' },
    ]);
    expect(await kinds(recipeId)).toEqual([null]);
  });

  it('keeps an override through save_recipe_recording_edits', async () => {
    const recipeId = await save(user(ids.editor), { title: 'R' }, [
      { original_text: 'garlic', buyAs: 'pantry' },
    ]);
    await queryAs(
      db,
      user(ids.editor),
      'select public.save_recipe_recording_edits($1::jsonb, $2::jsonb, $3::jsonb)',
      [
        JSON.stringify({ id: recipeId, title: 'R' }),
        JSON.stringify([{ original_text: 'garlic' }]),
        JSON.stringify([]),
      ],
    );
    expect(await kinds(recipeId)).toEqual(['pantry']);
  });
});

describe('save_recipe grants', () => {
  it('stays closed to anon and open to a member', async () => {
    const code = await errorCode(() =>
      queryAs(db, anon, 'select public.save_recipe($1::jsonb, $2::jsonb)', [
        JSON.stringify({ title: 'X' }),
        '[]',
      ]),
    );
    expect(code).toBe(INSUFFICIENT_PRIVILEGE);
    const { rows } = await db.query<{ roles: string[] }>(
      `select coalesce(array_agg(distinct r.rolname::text order by r.rolname::text), '{}') as roles
       from pg_proc p
       cross join pg_roles r
       where p.oid = 'public.save_recipe(jsonb, jsonb)'::regprocedure
         and r.rolname in ('anon', 'authenticated', 'service_role')
         and has_function_privilege(r.rolname, p.oid, 'execute')`,
    );
    expect(rows[0]!.roles).toEqual(['authenticated']);
  });

  it('gives authenticated the column and anon and service_role nothing', async () => {
    const { rows } = await db.query<{ role: string; ok: boolean }>(
      `select r as role,
              has_column_privilege(r, 'public.recipe_ingredients', 'buy_as', 'select')
              or has_column_privilege(r, 'public.recipe_ingredients', 'buy_as', 'update') as ok
       from unnest(array['anon', 'authenticated', 'service_role']) as r`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.role, r.ok]))).toEqual({
      anon: false,
      authenticated: true,
      service_role: false,
    });
  });

  it('refuses a person who is not a member', async () => {
    const code = await errorCode(() =>
      save(user(ids.outsider), { title: 'X' }, [{ original_text: 'a', buyAs: 'pantry' }]),
    );
    expect([INSUFFICIENT_PRIVILEGE, '42501']).toContain(code);
  });
});
