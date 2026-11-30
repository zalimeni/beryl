import { hashDeviceToken } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

// A share that replaces an untouched recipe with no picture asks the web app
// for one (issue #432, item 2): recipes.picture_wanted_at.

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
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
  await createAuthUser(db, ids.editor);
  hash = await hashDeviceToken(TOKEN);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.recipes_rate_limits,
      public.recipes, public.attention_items, public.canonical_ingredients,
      public.import_runs cascade;
  `);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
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

async function savedByShare(): Promise<string> {
  const { rows } = await queryAs<{ v: { id: string } }>(
    db,
    service,
    'select public.recipes_save_recipe($1, $2, $3) as v',
    [hash, JSON.stringify(RECIPE), JSON.stringify(ROWS)],
  );
  const id = rows[0]!.v.id;
  // The first save asks for a picture too (issue #500). These tests cover
  // the replace step only, so start from a recipe with no flag.
  await db.query('update public.recipes set picture_wanted_at = null where id = $1', [id]);
  return id;
}

const CHANGED = { ...RECIPE, title: 'Better lentil soup' };

async function shareReplace(id: string, recipe: Record<string, unknown> = RECIPE) {
  const { rows } = await queryAs<{ v: { result: string } }>(
    db,
    service,
    'select public.recipes_replace_recipe($1, $2, $3, $4, $5, $6, null) as v',
    [hash, id, [URL_A], JSON.stringify(recipe), JSON.stringify(ROWS), URL_A],
  );
  return rows[0]!.v.result;
}

async function wanted(id: string): Promise<boolean> {
  const { rows } = await db.query<{ v: boolean }>(
    'select picture_wanted_at is not null as v from public.recipes where id = $1',
    [id],
  );
  return rows[0]!.v;
}

describe('picture_wanted_at', () => {
  it('is set when a share replaces an untouched recipe with no picture', async () => {
    const id = await savedByShare();
    expect(await wanted(id)).toBe(false);
    expect(await shareReplace(id, CHANGED)).toBe('replaced');
    expect(await wanted(id)).toBe(true);
  });

  it('does not move on a second changing replace', async () => {
    const id = await savedByShare();
    await shareReplace(id, CHANGED);
    const stamp = async () =>
      (
        await db.query<{ v: string }>(
          'select picture_wanted_at::text as v from public.recipes where id = $1',
          [id],
        )
      ).rows[0]!.v;
    const first = await stamp();
    expect(await shareReplace(id, { ...RECIPE, title: 'Even better lentil soup' })).toBe(
      'replaced',
    );
    expect(await stamp()).toBe(first);
  });

  it('is not set when the share changes nothing, so updated_at stays', async () => {
    const id = await savedByShare();
    expect(await shareReplace(id)).toBe('unchanged');
    expect(await wanted(id)).toBe(false);
  });

  it('is not set when the recipe has a picture', async () => {
    const id = await savedByShare();
    await db.query(`update public.recipes set image_path = $2 where id = $1`, [
      id,
      `${id}/${'a'.repeat(16)}.webp`,
    ]);
    expect(await shareReplace(id, CHANGED)).toBe('replaced');
    expect(await wanted(id)).toBe(false);
  });

  it('is not set when the recipe is edited', async () => {
    const id = await savedByShare();
    await db.query(
      `update public.recipes set reviewed_at = created_at + interval '1 minute' where id = $1`,
      [id],
    );
    expect(await shareReplace(id)).toBe('asked');
    expect(await wanted(id)).toBe(false);
  });

  it.each([
    ['an editor', ids.editor],
    ['an admin', ids.admin],
  ])('can be cleared by %s', async (_name, who) => {
    const id = await savedByShare();
    await shareReplace(id, CHANGED);
    const { rows } = await queryAs(
      db,
      user(who),
      'update public.recipes set picture_wanted_at = null where id = $1 returning id',
      [id],
    );
    expect(rows).toHaveLength(1);
    expect(await wanted(id)).toBe(false);
  });

  it('cannot be read or changed by anon', async () => {
    const id = await savedByShare();
    await shareReplace(id, CHANGED);
    await expect(
      queryAs(db, anon, 'update public.recipes set picture_wanted_at = null where id = $1', [id]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      queryAs(db, anon, 'select picture_wanted_at from public.recipes'),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await wanted(id)).toBe(true);
  });
});
