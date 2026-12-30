import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const NO_DATA_FOUND = 'P0002';
const INVALID_PARAMETER = '22023';
const CHECK_VIOLATION = '23514';

const ids = {
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  soup: '10000000-0000-4000-8000-000000000001',
  bread: '10000000-0000-4000-8000-000000000002',
  missing: '10000000-0000-4000-8000-000000000009',
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.editor, ids.outsider]) await createAuthUser(db, id);
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes cascade;');
  await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [ids.editor]);
  await db.query(
    `insert into public.recipes (id, title, notes, servings, steps, tags, courses)
     values ($1, 'Soup', 'Old note', 4, '{Boil.}', '{bad title}', '{main}'),
            ($2, 'Bread', null, null, '{Bake.}', '{}', '{}')`,
    [ids.soup, ids.bread],
  );
  await db.query(
    `insert into public.recipe_ingredients (recipe_id, position, original_text)
     values ($1, 0, '2 onions')`,
    [ids.soup],
  );
});

const update = (changes: unknown, as = user(ids.editor)) =>
  queryAs<{ result: unknown }>(
    db,
    as,
    'select public.connector_update_recipes($1::jsonb) as result',
    [JSON.stringify(changes)],
  );

const stored = async () =>
  (
    await db.query(
      `select title, notes, servings, steps, tags, courses::text[] as courses, status,
              reviewed_at, (select count(*)::int from public.recipe_ingredients) as lines
       from public.recipes order by id`,
    )
  ).rows;

describe('connector_update_recipes', () => {
  it('changes only the named fields and returns old and new values', async () => {
    const { rows } = await update([{ id: ids.soup, title: 'Onion soup', servings: null }]);
    expect(rows[0]?.result).toEqual([
      {
        id: ids.soup,
        title: 'Onion soup',
        tag_removed: false,
        old: { title: 'Soup', servings: 4 },
        new: { title: 'Onion soup', servings: null },
      },
    ]);
    expect((await stored())[0]).toEqual({
      title: 'Onion soup',
      notes: 'Old note',
      servings: null,
      steps: ['Boil.'],
      tags: ['bad title'],
      courses: ['main'],
      status: 'to_try',
      reviewed_at: null,
      lines: 1,
    });
  });

  it('changes lists, status, and times, and never marks a recipe reviewed', async () => {
    await update([
      {
        id: ids.soup,
        notes: null,
        tags: [],
        courses: ['side', 'main'],
        status: 'keep',
        active_minutes: 10,
        unattended_minutes: 30,
      },
    ]);
    expect((await stored())[0]).toMatchObject({
      notes: null,
      tags: [],
      courses: ['side', 'main'],
      status: 'keep',
      reviewed_at: null,
    });
  });

  it.each([
    ['a missing recipe', { id: ids.missing, title: 'x' }, NO_DATA_FOUND],
    ['a blank title', { id: ids.bread, title: ' ' }, CHECK_VIOLATION],
    ['a bad tag', { id: ids.bread, tags: ['Upper'] }, CHECK_VIOLATION],
    ['a field it may not change', { id: ids.bread, reviewed_at: null }, INVALID_PARAMETER],
    ['no fields', { id: ids.bread }, INVALID_PARAMETER],
    ['the same recipe twice', { id: ids.soup, title: 'y' }, INVALID_PARAMETER],
  ])('saves nothing for %s', async (_name, bad, code) => {
    const before = await stored();
    await expect(update([{ id: ids.soup, title: 'Changed' }, bad])).rejects.toMatchObject({ code });
    expect(await stored()).toEqual(before);
  });

  it.each([
    ['an empty list', []],
    ['more than 50', Array.from({ length: 51 }, () => ({ id: ids.soup, title: 'x' }))],
    ['not a list', { id: ids.soup, title: 'x' }],
  ])('refuses %s', async (_name, changes) => {
    await expect(update(changes)).rejects.toMatchObject({ code: INVALID_PARAMETER });
  });

  it('hides recipes from a signed-in person with no member row', async () => {
    await expect(update([{ id: ids.soup, title: 'x' }], user(ids.outsider))).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('is not executable by %s', async (_name, as) => {
    await expect(update([{ id: ids.soup, title: 'x' }], as)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});
