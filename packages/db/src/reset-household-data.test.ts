import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261126060000_reset_household_data.sql (issue #377).

const INSUFFICIENT_PRIVILEGE = '42501';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  device: '70000000-0000-4000-8000-000000000001',
  recipeA: '90000000-0000-4000-8000-000000000001',
  recipeB: '90000000-0000-4000-8000-000000000002',
  lineA: 'b0000000-0000-4000-8000-000000000001',
  line2: 'b0000000-0000-4000-8000-000000000002',
  onion: 'a0000000-0000-4000-8000-000000000001',
  main: 'c0000000-0000-4000-8000-000000000001',
  extra: 'c0000000-0000-4000-8000-000000000002',
  queue: 'd0000000-0000-4000-8000-000000000001',
  run: 'e0000000-0000-4000-8000-000000000001',
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.outsider]) await createAuthUser(db, id);
}, 60_000);

afterAll(async () => {
  await db.close();
});

/** Fill every table the reset touches or keeps, as the owner. */
beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.recipes, public.plan_entries,
      public.attention_items, public.grocery_queue,
      public.grocery_purchases, public.preferences, public.preference_notes,
      public.canonical_ingredients, public.parse_corrections, public.import_runs,
      public.pantry_checks, public.grocery_basket, public.feedback,
      public.share_lookup_limits, public.connector_usage cascade;
  `);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(`insert into public.connector_usage (user_id, last_used_at) values ($1, now())`, [
    ids.admin,
  ]);
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Test phone', $2, $3, 'sync')`,
    [ids.device, 'a'.repeat(64), ids.admin],
  );
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'onion')`, [
    ids.onion,
  ]);
  await db.query(
    `insert into public.pantry_checks (canonical_ingredient_id, level) values ($1, 'some')`,
    [ids.onion],
  );
  await db.query(
    `insert into public.ingredient_aliases (canonical_ingredient_id, alias)
                  values ($1, 'onions')`,
    [ids.onion],
  );
  await db.query(
    `insert into public.recipes (id, title, image_path)
     values ($1, 'Chilli', $3), ($2, 'Dal', null)`,
    [ids.recipeA, ids.recipeB, `${ids.recipeA}/${'a'.repeat(16)}.webp`],
  );
  await db.query(
    `insert into public.recipe_ingredients (id, recipe_id, position, original_text, needs_review)
     values ($1, $3, 0, '1 onion', false), ($2, $4, 0, '2 tomatos', true)`,
    [ids.lineA, ids.line2, ids.recipeA, ids.recipeB],
  );
  await db.query(
    `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind)
     values ($1, '2', '{}', '{}', 'fixed_reading')`,
    [ids.lineA],
  );
  // One import run that created recipe A and recorded one catalog entry.
  await db.query(`insert into public.import_runs (id, source) values ($1, 'paprika')`, [ids.run]);
  await db.query(
    `insert into public.import_run_recipes (run_id, recipe_id, kind, last_run_id)
     values ($1, $2, 'created', $1)`,
    [ids.run, ids.recipeA],
  );
  await db.query(
    `insert into public.import_run_ingredients (run_id, ingredient_id)
     values ($1, $2)`,
    [ids.run, ids.onion],
  );
  await db.query(
    `insert into public.recipe_sources (recipe_id, source_kind, content) values ($1, 'paprika', 'x')`,
    [ids.recipeA],
  );
  await db.query(`insert into public.recipe_share_links (recipe_id, token_hash) values ($1, $2)`, [
    ids.recipeA,
    'c'.repeat(64),
  ]);
  await db.query(
    `insert into public.share_lookup_limits (bucket, window_start, failures)
     values ('all', now(), 1)`,
  );
  await db.query(
    `insert into public.plan_entries (id, planned_on, slot, recipe_id)
     values ($1, '2026-11-17', 'weeknight_meal', $2)`,
    [ids.main, ids.recipeA],
  );
  await db.query(
    `insert into public.plan_entries (id, planned_on, slot, recipe_id, meal_id)
     values ($1, '2026-11-17', 'weeknight_meal', $2, $3)`,
    [ids.extra, ids.recipeB, ids.main],
  );
  await db.query(
    `insert into public.plan_entries (planned_on, slot, note)
     values ('2026-11-18', 'weeknight_meal', 'Day off')`,
  );
  await db.query(
    `insert into public.cooked_meals (recipe_id, plan_entry_id) values ($1, $2), ($3, null)`,
    [ids.recipeA, ids.main, ids.recipeB],
  );
  await db.exec(`
    insert into public.attention_items (kind, summary)
    values ('import_failed', 'x'), ('other', 'y');
  `);
  await db.query(`insert into public.grocery_queue (id, title) values ($1, 'Onion')`, [ids.queue]);
  await db.query(`insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`, [
    ids.queue,
    ids.recipeA,
  ]);
  await db.query(`insert into public.grocery_basket (recipe_id, batch) values ($1, 2)`, [
    ids.recipeB,
  ]);
  await db.exec(`
    insert into public.grocery_purchases (item_key, title, completed_at, completed_at_source)
    values ('t:milk', 'Milk', now(), 'reminders');
    insert into public.preferences (rule_text) values ('fixture rule');
    insert into public.preference_notes (note_text, expires_on)
    values ('fixture note', current_date + 1);
    update public.household_settings set adults = 2;
  `);
  await db.query(
    `insert into public.recipes_rate_limits (device_id, window_start, request_count)
     values ($1, now(), 1)`,
    [ids.device],
  );
  await db.query(
    `insert into public.feedback (created_by, page_path, body) values ($1, '/plan', 'fixture')`,
    [ids.admin],
  );
  await db.exec(`
  `);
});

async function count(table: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from ${table}`);
  return rows[0]!.n;
}

const reset = (actor: Actor) =>
  queryAs<{ r: Record<string, number> }>(db, actor, 'select public.reset_household_data() as r');

const DELETED = [
  'public.recipes',
  'public.recipe_ingredients',
  'public.plan_entries',
  'public.cooked_meals',
  'public.attention_items',
  'public.parse_corrections',
  'public.grocery_queue',
  'public.grocery_queue_recipes',
  'public.grocery_purchases',
  'public.import_runs',
  'public.import_run_recipes',
  'public.import_run_ingredients',
  'public.recipe_sources',
  'public.recipe_share_links',
  'public.pantry_checks',
  'public.grocery_basket',
] as const;

const KEPT = [
  'public.members',
  'public.grocery_devices',
  'public.connector_usage',
  'public.household_settings',
  'public.preferences',
  'public.preference_notes',
  'public.canonical_ingredients',
  'public.ingredient_aliases',
  'public.starter_catalog',
  'public.starter_aliases',
  'public.recipes_rate_limits',
  'public.share_lookup_limits',
  'public.feedback',
  'auth.users',
] as const;

describe('who may reset', () => {
  it.each([
    ['an editor', user(ids.editor)],
    ['a signed-in non-member', user(ids.outsider)],
  ])('refuses %s with 42501 and deletes nothing', async (_name, actor) => {
    await expect(reset(actor)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    for (const table of DELETED) expect(await count(table), table).toBeGreaterThan(0);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('does not let %s run the function at all', async (_name, actor) => {
    await expect(reset(actor)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    expect(await count('public.recipes')).toBe(2);
  });

  it('refuses a signed-in user whose member row is gone', async () => {
    await db.query('delete from public.members where user_id = $1', [ids.editor]);
    await expect(reset(user(ids.editor))).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});

describe('function grants', () => {
  it('lets only authenticated run it', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role,
              has_function_privilege(r, 'public.reset_household_data(boolean)', 'execute') as allowed
       from unnest(array['public', 'anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'public', allowed: false },
      { role: 'service_role', allowed: false },
    ]);
  });

  it('is security definer with an empty search path', async () => {
    const { rows } = await db.query<{ definer: boolean; config: string[] }>(
      `select prosecdef as definer, proconfig as config
       from pg_proc where oid = 'public.reset_household_data(boolean)'::regprocedure`,
    );
    expect(rows[0]).toEqual({ definer: true, config: ['search_path=""'] });
  });
});

describe('the table lists', () => {
  it('cover every base table in public, so a new table must be placed on purpose', async () => {
    const { rows } = await db.query<{ t: string }>(
      `select 'public.' || table_name as t from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    const listed = [...DELETED, ...KEPT.filter((t) => t.startsWith('public.'))];
    expect(rows.map((r) => r.t).sort()).toEqual([...listed].sort());
  });
});

describe('an admin resets', () => {
  it('deletes the household data and keeps the rest', async () => {
    const { rows } = await reset(user(ids.admin));
    expect(rows[0]!.r).toEqual({
      recipes: 2,
      recipe_lines: 2,
      plan_entries: 3,
      cooked_meals: 2,
      grocery_lines: 1,
      grocery_purchases: 1,
      to_fix_items: 2,
      failed_imports: 1,
      corrections: 1,
      pictures: 1,
      import_runs: 1,
    });
    for (const table of DELETED) expect(await count(table), table).toBe(0);
    for (const table of KEPT) expect(await count(table), table).toBeGreaterThan(0);
  });

  it('leaves the member rows, roles, devices, settings, and catalog as they were', async () => {
    await reset(user(ids.admin));
    const { rows: members } = await db.query(
      'select user_id, role from public.members order by role',
    );
    expect(members).toEqual([
      { user_id: ids.admin, role: 'admin' },
      { user_id: ids.editor, role: 'editor' },
    ]);
    expect(await count('public.grocery_devices')).toBe(1);
    const { rows: settings } = await db.query<{ adults: number }>(
      'select adults from public.household_settings',
    );
    expect(settings).toEqual([{ adults: 2 }]);
    expect(await count('public.canonical_ingredients')).toBe(1);
    expect(await count('public.ingredient_aliases')).toBe(1);
  });

  it('sets every ingredient stock_lasts back to normal, and keeps the ingredient', async () => {
    await db.query(`update public.canonical_ingredients set stock_lasts = 'fast'`);
    await reset(user(ids.admin));
    const { rows } = await db.query('select name, stock_lasts from public.canonical_ingredients');
    expect(rows).toEqual([{ name: 'onion', stock_lasts: 'normal' }]);
  });

  it('is safe to run twice, and on empty tables', async () => {
    await reset(user(ids.admin));
    const { rows } = await reset(user(ids.admin));
    expect(Object.values(rows[0]!.r).every((n) => n === 0)).toBe(true);
  });

  it('lets the household start again afterwards', async () => {
    await reset(user(ids.admin));
    await db.query(`insert into public.recipes (title) values ('Fresh start')`);
    expect(await count('public.recipes')).toBe(1);
  });
});
