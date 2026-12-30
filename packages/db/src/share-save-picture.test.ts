import { hashDeviceToken } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

// A recipe first saved by a share asks the web app for its picture
// (issue #500): recipes.picture_wanted_at, set by recipes_save_recipe().

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  device: '70000000-0000-4000-8000-000000000001',
  onion: '60000000-0000-4000-8000-000000000001',
};
const TOKEN = `bgs_${'A'.repeat(43)}`;
const URL_A = 'https://recipes.example/soup';
let hash = '';
let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, ids.admin);
  hash = await hashDeviceToken(TOKEN);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.recipes_rate_limits,
      public.recipes, public.attention_items, public.canonical_ingredients,
      public.import_runs cascade;
  `);
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [ids.admin]);
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Phone', $2, $3, 'recipes')`,
    [ids.device, hash, ids.admin],
  );
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'onion')`, [
    ids.onion,
  ]);
});

afterAll(async () => {
  await db.close();
});

const RECIPE = {
  title: 'Lentil soup',
  source_name: 'Recipes Example',
  source_url: URL_A,
  servings: 4,
  active_minutes: 30,
  steps: ['Soften the onion.', 'Simmer.'],
};
const ROWS = [
  {
    position: 0,
    section: null,
    original_text: '1 onion',
    quantity: 1,
    quantity_max: null,
    unit: null,
    canonical_ingredient_id: ids.onion,
    note: null,
    needs_review: false,
    item: 'onion',
    flag_only_unmatched: false,
  },
];

type Saved = { id: string; already: boolean };

async function shareSave(recipe: Record<string, unknown>, partial = false): Promise<Saved> {
  const { rows } = await queryAs<{ v: Saved }>(
    db,
    service,
    'select public.recipes_save_recipe($1, $2, $3, $4) as v',
    [hash, JSON.stringify(recipe), JSON.stringify(ROWS), partial],
  );
  return rows[0]!.v;
}

async function wanted(id: string): Promise<boolean> {
  const { rows } = await db.query<{ v: boolean }>(
    'select picture_wanted_at is not null as v from public.recipes where id = $1',
    [id],
  );
  return rows[0]!.v;
}

describe('recipes_save_recipe and picture_wanted_at', () => {
  it.each([
    ['a link', RECIPE, false],
    ['a page with only a preview', RECIPE, true],
    ['a page with no source link', { ...RECIPE, source_url: null }, false],
  ])('sets the flag on a new recipe saved from %s', async (_name, recipe, partial) => {
    const saved = await shareSave(recipe, partial);
    expect(saved.already).toBe(false);
    expect(await wanted(saved.id)).toBe(true);
  });

  it('does not set the flag on a recipe that is already saved', async () => {
    const first = await shareSave(RECIPE);
    await db.query(`update public.recipes set picture_wanted_at = null where id = $1`, [first.id]);
    const again = await shareSave(RECIPE);
    expect(again).toMatchObject({ id: first.id, already: true });
    expect(await wanted(first.id)).toBe(false);
  });

  it('leaves a recipe that has a picture alone on a repeat share', async () => {
    // The save path carries no picture, so a recipe with one is an already
    // saved recipe. It stays unflagged.
    const first = await shareSave(RECIPE);
    await db.query(
      `update public.recipes set image_path = $2, picture_wanted_at = null where id = $1`,
      [first.id, `${first.id}/${'a'.repeat(16)}.webp`],
    );
    await shareSave(RECIPE);
    expect(await wanted(first.id)).toBe(false);
  });

  it.each([
    ['anon', anon],
    ['a signed-in user', user(ids.admin)],
  ])('cannot be called by %s', async (_name, actor) => {
    await expect(
      queryAs(db, actor, 'select public.recipes_save_recipe($1, $2, $3, false)', [
        hash,
        JSON.stringify(RECIPE),
        JSON.stringify(ROWS),
      ]),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
