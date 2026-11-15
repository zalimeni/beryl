import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const NOT_NULL_VIOLATION = '23502';
const INVALID_TEXT_REPRESENTATION = '22P02';
const INVALID_PARAMETER = '22023';
const NO_DATA_FOUND = 'P0002';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
  missing: '10000000-0000-4000-8000-0000000000ff',
  canonical: '20000000-0000-4000-8000-000000000001',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
  outsider: user(ids.outsider),
} satisfies Record<string, Actor>;

interface IngredientInput {
  position?: number;
  section?: string | null;
  original_text: string;
  quantity?: number | null;
  quantity_max?: number | null;
  unit?: string | null;
  canonical_ingredient_id?: string | null;
  note?: string | null;
  needs_review?: boolean;
}

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.groceries, ids.outsider]) {
    await createAuthUser(db, id);
  }
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.canonical_ingredients cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
  );
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'fixture')`, [
    ids.canonical,
  ]);
});

afterAll(async () => {
  await db.close();
});

/** Call save_recipe as an actor. Returns the new or updated recipe id. */
async function save(
  actor: Actor,
  recipe: Record<string, unknown>,
  ingredients: IngredientInput[] = [],
): Promise<string> {
  const result = await queryAs<{ id: string }>(
    db,
    actor,
    'select public.save_recipe($1::jsonb, $2::jsonb) as id',
    [JSON.stringify(recipe), JSON.stringify(ingredients)],
  );
  return result.rows[0]!.id;
}

function dbError(error: unknown): { code: string; message: string } {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return error as { code: string; message: string };
  }
  throw error;
}

/** Run save_recipe and return the database error it raised. */
async function saveError(
  actor: Actor,
  recipe: unknown,
  ingredients: unknown = [],
): Promise<{ code: string; message: string }> {
  try {
    await queryAs(db, actor, 'select public.save_recipe($1::jsonb, $2::jsonb)', [
      JSON.stringify(recipe),
      JSON.stringify(ingredients),
    ]);
  } catch (error) {
    return dbError(error);
  }
  throw new Error('expected save_recipe to fail');
}

async function lines(recipeId: string) {
  const { rows } = await db.query<{
    position: number;
    section: string | null;
    original_text: string;
    quantity: string | null;
    unit: string | null;
    canonical_ingredient_id: string | null;
    needs_review: boolean;
  }>(
    `select position, section, original_text, quantity, unit, canonical_ingredient_id, needs_review
     from public.recipe_ingredients where recipe_id = $1 order by position`,
    [recipeId],
  );
  return rows;
}

async function recipeRow(id: string) {
  const { rows } = await db.query<Record<string, unknown>>(
    'select * from public.recipes where id = $1',
    [id],
  );
  return rows[0];
}

const fullRecipe = {
  title: 'Test soup',
  source_name: 'A book',
  source_url: 'https://example.com/soup',
  servings: 4,
  steps: ['Chop.', 'Simmer.'],
  notes: 'Good on day two.',
  active_minutes: 15,
  unattended_minutes: 30,
  role: 'quick',
  status: 'keep',
  rating: 4,
};

describe('save_recipe create', () => {
  it.each(['admin', 'editor'] as const)('lets %s create a recipe with lines', async (name) => {
    const id = await save(actors[name], fullRecipe, [
      {
        position: 0,
        original_text: '1 onion',
        quantity: 1,
        canonical_ingredient_id: ids.canonical,
      },
      { position: 1, section: 'sauce', original_text: '2 tbsp oil', quantity: 2, unit: 'tbsp' },
    ]);

    expect(await recipeRow(id)).toMatchObject({
      title: 'Test soup',
      source_name: 'A book',
      source_url: 'https://example.com/soup',
      servings: 4,
      steps: ['Chop.', 'Simmer.'],
      notes: 'Good on day two.',
      active_minutes: 15,
      unattended_minutes: 30,
      role: 'quick',
      status: 'keep',
      rating: 4,
      reviewed_at: null,
    });
    expect(await lines(id)).toEqual([
      {
        position: 0,
        section: null,
        original_text: '1 onion',
        quantity: '1',
        unit: null,
        canonical_ingredient_id: ids.canonical,
        needs_review: false,
      },
      {
        position: 1,
        section: 'sauce',
        original_text: '2 tbsp oil',
        quantity: '2',
        unit: 'tbsp',
        canonical_ingredient_id: null,
        needs_review: false,
      },
    ]);
  });

  it('uses column defaults for role, status, and steps', async () => {
    const id = await save(actors.editor, { title: 'Plain' });
    expect(await recipeRow(id)).toMatchObject({ role: 'either', status: 'to_try', steps: [] });
  });

  it('treats a null id like a missing id', async () => {
    const id = await save(actors.editor, { id: null, title: 'Null id' });
    expect(await recipeRow(id)).toMatchObject({ title: 'Null id' });
  });

  it('stamps reviewed_at only when reviewed is true', async () => {
    const plain = await save(actors.editor, { title: 'A' });
    const reviewed = await save(actors.editor, { title: 'B', reviewed: true });
    const notReviewed = await save(actors.editor, { title: 'C', reviewed: false });
    expect((await recipeRow(plain))!.reviewed_at).toBeNull();
    expect((await recipeRow(reviewed))!.reviewed_at).toBeInstanceOf(Date);
    expect((await recipeRow(notReviewed))!.reviewed_at).toBeNull();
  });

  it('ignores unknown keys', async () => {
    const id = await save(
      actors.editor,
      {
        title: 'Extra keys',
        created_at: '2000-01-01T00:00:00Z',
        reviewed_at: '2000-01-01T00:00:00Z',
        updated_at: '2000-01-01T00:00:00Z',
        nonsense: true,
      },
      [{ original_text: '1 thing', id: ids.missing, recipe_id: ids.missing } as IngredientInput],
    );
    const row = (await recipeRow(id))!;
    expect(row.reviewed_at).toBeNull();
    expect((row.created_at as Date).getFullYear()).toBeGreaterThan(2020);
    expect(await lines(id)).toHaveLength(1);
  });

  it('numbers lines by array order when position is missing', async () => {
    const id = await save(actors.editor, { title: 'Order' }, [
      { original_text: 'first' },
      { original_text: 'second' },
      { original_text: 'third' },
    ]);
    expect((await lines(id)).map((line) => [line.position, line.original_text])).toEqual([
      [0, 'first'],
      [1, 'second'],
      [2, 'third'],
    ]);
  });

  it('allows an empty ingredient array', async () => {
    const id = await save(actors.editor, { title: 'No lines' }, []);
    expect(await lines(id)).toEqual([]);
  });

  it('rolls back the recipe when a line fails', async () => {
    const error = await saveError(actors.editor, { title: 'Doomed' }, [
      { position: 0, original_text: 'ok' },
      { position: 0, original_text: 'duplicate position' },
    ]);
    expect(error.code).toBe(UNIQUE_VIOLATION);
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(0);
  });
});

describe('save_recipe update', () => {
  async function seedRecipe(): Promise<string> {
    return save(actors.admin, fullRecipe, [
      { position: 0, original_text: 'old one' },
      { position: 1, original_text: 'old two' },
      { position: 2, original_text: 'old three' },
    ]);
  }

  it.each(['admin', 'editor'] as const)('lets %s update a recipe', async (name) => {
    const id = await seedRecipe();
    const returned = await save(
      actors[name],
      { ...fullRecipe, id, title: 'Renamed', rating: 5, reviewed: true },
      [{ position: 0, original_text: 'new one', needs_review: true }],
    );
    expect(returned).toBe(id);
    expect(await recipeRow(id)).toMatchObject({ title: 'Renamed', rating: 5 });
    expect((await recipeRow(id))!.reviewed_at).toBeInstanceOf(Date);
    expect(await lines(id)).toEqual([
      expect.objectContaining({ position: 0, original_text: 'new one', needs_review: true }),
    ]);
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(1);
  });

  it('replaces every line, including a shorter or reordered list', async () => {
    const id = await seedRecipe();
    await save(actors.editor, { ...fullRecipe, id }, [
      { position: 0, original_text: 'new a' },
      { position: 1, original_text: 'new b' },
    ]);
    expect((await lines(id)).map((line) => line.original_text)).toEqual(['new a', 'new b']);
    await save(actors.editor, { ...fullRecipe, id }, []);
    expect(await lines(id)).toEqual([]);
  });

  it('clears optional fields that are missing and keeps role, status, steps', async () => {
    const id = await seedRecipe();
    await save(actors.editor, { id, title: 'Bare' });
    expect(await recipeRow(id)).toMatchObject({
      title: 'Bare',
      source_name: null,
      source_url: null,
      servings: null,
      notes: null,
      active_minutes: null,
      unattended_minutes: null,
      rating: null,
      role: 'quick',
      status: 'keep',
      steps: ['Chop.', 'Simmer.'],
    });
  });

  it('keeps reviewed_at when reviewed is not true', async () => {
    const id = await save(actors.editor, { ...fullRecipe, reviewed: true });
    const before = (await recipeRow(id))!.reviewed_at;
    await save(actors.editor, { ...fullRecipe, id, title: 'Again' });
    expect((await recipeRow(id))!.reviewed_at).toEqual(before);
  });

  it('moves updated_at forward', async () => {
    const id = await seedRecipe();
    await db.query(`update public.recipes set updated_at = '2000-01-01T00:00:00Z' where id = $1`, [
      id,
    ]);
    await save(actors.editor, { ...fullRecipe, id });
    expect(((await recipeRow(id))!.updated_at as Date).getFullYear()).toBeGreaterThan(2020);
  });

  it('keeps the old lines when a new line fails', async () => {
    const id = await seedRecipe();
    const error = await saveError(actors.editor, { ...fullRecipe, id, title: 'Changed' }, [
      { position: 0, original_text: 'new a' },
      { position: 1, original_text: 'new b' },
      { position: 1, original_text: 'duplicate position' },
    ]);
    expect(error.code).toBe(UNIQUE_VIOLATION);
    expect((await lines(id)).map((line) => line.original_text)).toEqual([
      'old one',
      'old two',
      'old three',
    ]);
    expect(await recipeRow(id)).toMatchObject({ title: 'Test soup' });
  });

  it.each([
    ['a blank original_text', { position: 0, original_text: '   ' }, CHECK_VIOLATION],
    ['a zero quantity', { position: 0, original_text: 'x', quantity: 0 }, CHECK_VIOLATION],
    [
      'a backwards range',
      { position: 0, original_text: 'x', quantity: 3, quantity_max: 2 },
      CHECK_VIOLATION,
    ],
    ['a negative position', { position: -1, original_text: 'x' }, CHECK_VIOLATION],
    ['a missing original_text', { position: 0 }, NOT_NULL_VIOLATION],
    [
      'an unknown canonical ingredient',
      { position: 0, original_text: 'x', canonical_ingredient_id: ids.missing },
      '23503',
    ],
  ])('keeps the old lines after %s', async (_label, line, code) => {
    const id = await seedRecipe();
    const error = await saveError(actors.editor, { ...fullRecipe, id }, [line]);
    expect(error.code).toBe(code);
    expect(await lines(id)).toHaveLength(3);
  });

  it('raises when the id does not exist', async () => {
    const error = await saveError(actors.editor, { id: ids.missing, title: 'Ghost' });
    expect(error).toMatchObject({ code: NO_DATA_FOUND, message: 'recipe not found' });
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(0);
  });

  it('raises when the id is not a uuid', async () => {
    const error = await saveError(actors.editor, { id: 'nope', title: 'Bad id' });
    expect(error.code).toBe(INVALID_TEXT_REPRESENTATION);
  });
});

describe('save_recipe access', () => {
  it.each(['groceries', 'outsider'] as const)('stops %s creating a recipe', async (name) => {
    const error = await saveError(actors[name], { title: 'Not allowed' });
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(0);
  });

  it.each(['groceries', 'outsider'] as const)(
    'stops %s updating a recipe, and leaves its lines',
    async (name) => {
      const id = await save(actors.admin, { title: 'Mine' }, [{ original_text: 'keep me' }]);
      const error = await saveError(actors[name], { id, title: 'Hijacked' }, []);
      expect(error).toMatchObject({ code: NO_DATA_FOUND, message: 'recipe not found' });
      expect(await recipeRow(id)).toMatchObject({ title: 'Mine' });
      expect(await lines(id)).toHaveLength(1);
    },
  );

  it('stops anon from calling the function', async () => {
    const create = await saveError(anon, { title: 'Not allowed' });
    expect(create.code).toBe(INSUFFICIENT_PRIVILEGE);
    const id = await save(actors.admin, { title: 'Mine' });
    const update = await saveError(anon, { id, title: 'Hijacked' });
    expect(update.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await recipeRow(id)).toMatchObject({ title: 'Mine' });
  });

  it('is executable by authenticated only', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role,
              has_function_privilege(r, 'public.save_recipe(jsonb, jsonb)', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r
       order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });

  it('runs as the caller with a fixed search path', async () => {
    const { rows } = await db.query<{ prosecdef: boolean; proconfig: string[] }>(
      `select prosecdef, proconfig from pg_proc where proname = 'save_recipe'`,
    );
    expect(rows).toEqual([{ prosecdef: false, proconfig: ['search_path=""'] }]);
  });
});

describe('save_recipe constraints and input', () => {
  it.each([
    ['an empty title', { title: '' }, CHECK_VIOLATION],
    ['a blank title', { title: '   ' }, CHECK_VIOLATION],
    ['a missing title', {}, NOT_NULL_VIOLATION],
    ['zero servings', { title: 'x', servings: 0 }, CHECK_VIOLATION],
    ['negative active minutes', { title: 'x', active_minutes: -1 }, CHECK_VIOLATION],
    ['negative unattended minutes', { title: 'x', unattended_minutes: -5 }, CHECK_VIOLATION],
    ['rating 0', { title: 'x', rating: 0 }, CHECK_VIOLATION],
    ['rating 6', { title: 'x', rating: 6 }, CHECK_VIOLATION],
    ['an unknown role', { title: 'x', role: 'sometimes' }, INVALID_TEXT_REPRESENTATION],
    ['an unknown status', { title: 'x', status: 'gone' }, INVALID_TEXT_REPRESENTATION],
  ])('rejects %s on create', async (_label, recipe, code) => {
    expect((await saveError(actors.editor, recipe)).code).toBe(code);
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(0);
  });

  it('rejects a bad value on update and leaves the recipe', async () => {
    const id = await save(actors.editor, { title: 'Fine', rating: 3 });
    const error = await saveError(actors.editor, { id, title: 'Fine', rating: 9 });
    expect(error.code).toBe(CHECK_VIOLATION);
    expect(await recipeRow(id)).toMatchObject({ rating: 3 });
  });

  it.each([
    ['a null recipe', null, [], INVALID_PARAMETER],
    ['a recipe that is an array', [], [], INVALID_PARAMETER],
    ['null ingredients', { title: 'x' }, null, INVALID_PARAMETER],
    ['ingredients that are an object', { title: 'x' }, {}, INVALID_PARAMETER],
  ])('rejects %s', async (_label, recipe, ingredients, code) => {
    expect((await saveError(actors.editor, recipe, ingredients)).code).toBe(code);
  });

  it('does not wipe lines when ingredients is null', async () => {
    const id = await save(actors.editor, { title: 'Keep' }, [{ original_text: 'stay' }]);
    await saveError(actors.editor, { id, title: 'Keep' }, null);
    expect(await lines(id)).toHaveLength(1);
  });
});
