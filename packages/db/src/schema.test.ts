import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const INVALID_TEXT_REPRESENTATION = '22P02';

let db: PGlite;

// Booting PGlite and applying migrations takes a couple of seconds, so build
// one database per file and empty the tables between tests.
beforeAll(async () => {
  db = await createMigratedDb();
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate recipes, canonical_ingredients cascade');
});

afterAll(async () => {
  await db.close();
});

async function insertRecipe(title = 'Test recipe'): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'insert into recipes (title) values ($1) returning id',
    [title],
  );
  return rows[0]!.id;
}

async function insertCanonical(name = 'tomato'): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'insert into canonical_ingredients (name) values ($1) returning id',
    [name],
  );
  return rows[0]!.id;
}

async function insertLine(
  recipeId: string,
  position: number,
  extra: {
    quantity?: number | null;
    quantityMax?: number | null;
    canonicalId?: string | null;
  } = {},
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into recipe_ingredients
       (recipe_id, position, original_text, quantity, quantity_max, canonical_ingredient_id)
     values ($1, $2, 'some text', $3, $4, $5) returning id`,
    [
      recipeId,
      position,
      extra.quantity ?? null,
      extra.quantityMax ?? null,
      extra.canonicalId ?? null,
    ],
  );
  return rows[0]!.id;
}

async function count(table: string, where = 'true'): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `select count(*)::int as n from ${table} where ${where}`,
  );
  return rows[0]!.n;
}

describe('migrations', () => {
  it('create the expected tables', async () => {
    const { rows } = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' order by table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'active_preference_notes',
      'attention_items',
      'attention_summary',
      'canonical_ingredients',
      'catalog_usage',
      'connector_usage',
      'cooked_meals',
      'feedback',
      'fixture_export_lines',
      'grocery_basket',
      'grocery_devices',
      'grocery_purchases',
      'grocery_queue',
      'grocery_queue_recipes',
      'household_settings',
      'import_run_ingredients',
      'import_run_recipes',
      'import_runs',
      'ingredient_aliases',
      'lines_to_fix',
      'members',
      'pantry_checks',
      'parse_corrections',
      'plan_entries',
      'preference_notes',
      'preferences',
      'recipe_cook_stats',
      'recipe_ingredients',
      'recipe_list',
      'recipe_share_links',
      'recipe_sources',
      'recipes',
      'recipes_rate_limits',
      'share_lookup_limits',
      'starter_aliases',
      'starter_catalog',
      'unmatched_wordings',
    ]);
  });

  it('create the expected enum types and labels', async () => {
    const { rows } = await db.query<{ typname: string; labels: string[] }>(
      `select t.typname, array_agg(e.enumlabel::text order by e.enumsortorder) as labels
       from pg_type t join pg_enum e on e.enumtypid = t.oid
       group by t.typname order by t.typname`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.typname, r.labels]))).toEqual({
      attention_kind: [
        'import_failed',
        'recipe_incomplete',
        'grocery_unmapped',
        'other',
        'import_again',
      ],
      correction_kind: [
        'confirmed_right',
        'fixed_reading',
        'matched_ingredient',
        'new_ingredient',
        'reported_wrong',
        'line_edited',
      ],
      food_group: [
        'vegetable',
        'fruit',
        'grain',
        'protein',
        'dairy',
        'legume',
        'nut_seed',
        'fat_oil',
        'herb_spice',
        'sweetener',
        'condiment',
        'beverage',
        'other',
      ],
      grocery_buy_as: ['pantry', 'whole', 'measured'],
      grocery_line_status: ['pending', 'claimed', 'on_list', 'bought', 'removed'],
      device_purpose: ['sync', 'recipes'],
      feedback_kind: ['general', 'import_problem', 'import_fixes'],
      feedback_status: ['new', 'triaged', 'dismissed'],
      member_role: ['admin', 'editor'],
      plan_slot: ['prep_session', 'weeknight_meal', 'leftovers', 'frozen'],
      preference_rule_type: ['reduce', 'avoid_as_main'],
      recipe_course: [
        'main',
        'side',
        'dessert',
        'breakfast',
        'baking',
        'snack',
        'drink',
        'component',
      ],
      recipe_role: ['prep', 'quick', 'either'],
      recipe_status: ['to_try', 'keep', 'retired'],
      shelf_life_class: ['staple', 'long_life', 'perishable'],
      stock_lasts: ['fast', 'normal', 'slow'],
      stock_level: ['plenty', 'some', 'low', 'out'],
      stock_mode: ['smart', 'always', 'never'],
    });
  });

  it('create the specified indexes', async () => {
    const { rows } = await db.query<{ indexdef: string }>(
      `select indexdef from pg_indexes where schemaname = 'public'`,
    );
    const defs = rows.map((r) => r.indexdef);
    const has = (fragment: string) => defs.some((d) => d.includes(fragment));
    expect(has('ON public.recipes USING btree (status)')).toBe(true);
    expect(has('ON public.recipes USING btree (role)')).toBe(true);
    expect(has('ON public.recipe_ingredients USING btree (recipe_id)')).toBe(true);
    expect(has('ON public.recipe_ingredients USING btree (canonical_ingredient_id)')).toBe(true);
    expect(has('ON public.recipe_ingredients USING btree (recipe_id) WHERE needs_review')).toBe(
      true,
    );
    expect(has('ON public.ingredient_aliases USING btree (canonical_ingredient_id)')).toBe(true);
  });

  it('comment on every table', async () => {
    const { rows } = await db.query<{ relname: string; description: string | null }>(
      `select c.relname, obj_description(c.oid, 'pg_class') as description
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'`,
    );
    expect(rows).toHaveLength(29);
    for (const row of rows) expect(row.description, row.relname).toBeTruthy();
  });
});

describe('seed', () => {
  it('applies on top of the migrations with generic data', async () => {
    const seeded = await createMigratedDb({ seed: true });
    try {
      const countOf = async (table: string) =>
        (await seeded.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n;
      expect(await countOf('canonical_ingredients')).toBeGreaterThanOrEqual(20);
      expect(await countOf('ingredient_aliases')).toBeGreaterThan(0);
      // The test recipes need the seed's test people, which the shim lacks.
      expect(await countOf('recipes')).toBe(0);

      const { rows } = await seeded.query<{ canonical: string }>(
        `select c.name as canonical from ingredient_aliases a
         join canonical_ingredients c on c.id = a.canonical_ingredient_id
         where a.alias = 'scallion'`,
      );
      expect(rows).toEqual([{ canonical: 'green onion' }]);
    } finally {
      await seeded.close();
    }
  }, 60_000);
});

describe('enums', () => {
  it.each([
    ['recipes', 'role', "insert into recipes (title, role) values ('t', 'nope')"],
    ['recipes', 'status', "insert into recipes (title, status) values ('t', 'nope')"],
    [
      'canonical_ingredients',
      'food_group',
      "insert into canonical_ingredients (name, food_group) values ('x', 'nope')",
    ],
    [
      'canonical_ingredients',
      'shelf_life_class',
      "insert into canonical_ingredients (name, shelf_life_class) values ('x', 'nope')",
    ],
  ])('reject an unknown value for %s.%s', async (_table, _column, sql) => {
    await expect(db.query(sql)).rejects.toMatchObject({ code: INVALID_TEXT_REPRESENTATION });
  });

  it('apply the documented defaults', async () => {
    const id = await insertRecipe();
    const { rows } = await db.query(`select role, status, steps from recipes where id = $1`, [id]);
    expect(rows).toEqual([{ role: 'either', status: 'to_try', steps: [] }]);

    const canonicalId = await insertCanonical();
    const canonical = await db.query(
      `select food_group, shelf_life_class, grams_per_unit from canonical_ingredients where id = $1`,
      [canonicalId],
    );
    expect(canonical.rows).toEqual([
      { food_group: 'other', shelf_life_class: 'long_life', grams_per_unit: {} },
    ]);
  });
});

describe('canonical_ingredients', () => {
  it('rejects an uppercase name', async () => {
    await expect(insertCanonical('Tomato')).rejects.toMatchObject({
      code: CHECK_VIOLATION,
      constraint: 'canonical_ingredients_name_lowercase',
    });
  });

  it('rejects a duplicate name', async () => {
    await insertCanonical('tomato');
    await expect(insertCanonical('tomato')).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it.each([['[]'], ['"text"'], ['3'], ['null']])(
    'rejects grams_per_unit %s that is not an object',
    async (json) => {
      await expect(
        db.query(
          `insert into canonical_ingredients (name, grams_per_unit) values ('x', $1::jsonb)`,
          [json],
        ),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    },
  );

  it('accepts a grams_per_unit object', async () => {
    await db.query(
      `insert into canonical_ingredients (name, grams_per_unit) values ('flour', '{"cup": 125}')`,
    );
    expect(await count('canonical_ingredients')).toBe(1);
  });
});

describe('ingredient_aliases', () => {
  it('rejects an uppercase alias', async () => {
    const id = await insertCanonical('green onion');
    await expect(
      db.query(
        `insert into ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'Scallion')`,
        [id],
      ),
    ).rejects.toMatchObject({
      code: CHECK_VIOLATION,
      constraint: 'ingredient_aliases_alias_lowercase',
    });
  });

  it('rejects an alias used by two ingredients', async () => {
    const a = await insertCanonical('green onion');
    const b = await insertCanonical('leek');
    const sql = `insert into ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'scallion')`;
    await db.query(sql, [a]);
    await expect(db.query(sql, [b])).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it('cascades when the canonical ingredient is deleted', async () => {
    const id = await insertCanonical('green onion');
    await db.query(
      `insert into ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'scallion')`,
      [id],
    );
    await db.query('delete from canonical_ingredients where id = $1', [id]);
    expect(await count('ingredient_aliases')).toBe(0);
  });
});

describe('recipes', () => {
  it.each([
    ['empty title', `insert into recipes (title) values ('')`],
    ['blank title', `insert into recipes (title) values ('   ')`],
    ['zero servings', `insert into recipes (title, servings) values ('t', 0)`],
    ['negative active_minutes', `insert into recipes (title, active_minutes) values ('t', -1)`],
    [
      'negative unattended_minutes',
      `insert into recipes (title, unattended_minutes) values ('t', -1)`,
    ],
  ])('rejects %s', async (_name, sql) => {
    await expect(db.query(sql)).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('has no rating column', async () => {
    const { rows } = await db.query(
      `select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'recipes' and column_name = 'rating'`,
    );
    expect(rows).toEqual([]);
  });

  it('accepts zero minutes and null optional fields', async () => {
    await db.query(
      `insert into recipes (title, active_minutes, unattended_minutes) values ('t', 0, 0)`,
    );
    const { rows } = await db.query(`select servings, reviewed_at from recipes`);
    expect(rows).toEqual([{ servings: null, reviewed_at: null }]);
  });

  it('stores steps as an ordered array', async () => {
    await db.query(`insert into recipes (title, steps) values ('t', array['chop', 'cook'])`);
    const { rows } = await db.query(`select steps from recipes`);
    expect(rows).toEqual([{ steps: ['chop', 'cook'] }]);
  });
});

describe('recipe_ingredients', () => {
  it.each([
    ['zero quantity', { quantity: 0 }],
    ['negative quantity', { quantity: -1 }],
    ['quantity_max below quantity', { quantity: 3, quantityMax: 2 }],
  ])('rejects %s', async (_name, extra) => {
    const recipeId = await insertRecipe();
    await expect(insertLine(recipeId, 0, extra)).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it.each([
    ['a plain quantity', { quantity: 2 }],
    ['a range', { quantity: 2, quantityMax: 3 }],
    ['an equal range', { quantity: 2, quantityMax: 2 }],
    ['no quantity', {}],
  ])('accepts %s', async (_name, extra) => {
    const recipeId = await insertRecipe();
    await insertLine(recipeId, 0, extra);
    expect(await count('recipe_ingredients')).toBe(1);
  });

  it('rejects empty original_text and negative position', async () => {
    const recipeId = await insertRecipe();
    await expect(
      db.query(
        `insert into recipe_ingredients (recipe_id, position, original_text) values ($1, 0, ' ')`,
        [recipeId],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(insertLine(recipeId, -1)).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('rejects a duplicate (recipe_id, position) but allows it across recipes', async () => {
    const first = await insertRecipe('first');
    const second = await insertRecipe('second');
    await insertLine(first, 0);
    await expect(insertLine(first, 0)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    await insertLine(second, 0);
    expect(await count('recipe_ingredients')).toBe(2);
  });

  it('defaults needs_review to false', async () => {
    const recipeId = await insertRecipe();
    await insertLine(recipeId, 0);
    expect(await count('recipe_ingredients', 'needs_review')).toBe(0);
  });

  it('cascades when the recipe is deleted', async () => {
    const recipeId = await insertRecipe();
    await insertLine(recipeId, 0);
    await insertLine(recipeId, 1);
    await db.query('delete from recipes where id = $1', [recipeId]);
    expect(await count('recipe_ingredients')).toBe(0);
  });

  it('sets canonical_ingredient_id to null when the canonical row is deleted', async () => {
    const recipeId = await insertRecipe();
    const canonicalId = await insertCanonical();
    const lineId = await insertLine(recipeId, 0, { canonicalId });
    await db.query('delete from canonical_ingredients where id = $1', [canonicalId]);
    const { rows } = await db.query(
      `select canonical_ingredient_id from recipe_ingredients where id = $1`,
      [lineId],
    );
    expect(rows).toEqual([{ canonical_ingredient_id: null }]);
  });

  it('rejects a line for a missing recipe', async () => {
    await expect(insertLine('00000000-0000-0000-0000-000000000000', 0)).rejects.toMatchObject({
      code: '23503',
    });
  });
});

describe('updated_at', () => {
  async function stamps(table: string, id: string) {
    const { rows } = await db.query<{ created_at: Date; updated_at: Date }>(
      `select created_at, updated_at from ${table} where id = $1`,
      [id],
    );
    return rows[0]!;
  }

  // now() is fixed within a transaction, so each statement below runs in its
  // own implicit transaction and the pause guarantees a later timestamp.
  const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

  it('starts equal to created_at on insert', async () => {
    const before = await stamps('recipes', await insertRecipe());
    expect(before.updated_at.getTime()).toBe(before.created_at.getTime());
  });

  it.each([
    ['recipes', 'title', async () => insertRecipe()],
    ['canonical_ingredients', 'nutrient_ref', async () => insertCanonical()],
    ['recipe_ingredients', 'note', async () => insertLine(await insertRecipe(), 0)],
    [
      'ingredient_aliases',
      'alias',
      async () => {
        const canonicalId = await insertCanonical();
        const { rows } = await db.query<{ id: string }>(
          `insert into ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'a') returning id`,
          [canonicalId],
        );
        return rows[0]!.id;
      },
    ],
  ])('advances on update of %s', async (table, column, create) => {
    const id = await create();
    const before = await stamps(table, id);
    await pause();
    await db.query(`update ${table} set ${column} = 'changed' where id = $1`, [id]);
    const after = await stamps(table, id);
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime());
    expect(after.created_at.getTime()).toBe(before.created_at.getTime());
  });
});
