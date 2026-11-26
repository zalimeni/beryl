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
  outsider: '00000000-0000-4000-8000-000000000000',
  missing: '10000000-0000-4000-8000-0000000000ff',
  canonical: '20000000-0000-4000-8000-000000000001',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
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
  item?: string | null;
  flag_only_unmatched?: boolean;
}

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.outsider]) {
    await createAuthUser(db, id);
  }
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.canonical_ingredients cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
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
      { ...fullRecipe, id, title: 'Renamed', reviewed: true },
      [{ position: 0, original_text: 'new one', needs_review: true }],
    );
    expect(returned).toBe(id);
    expect(await recipeRow(id)).toMatchObject({ title: 'Renamed' });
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
  it.each(['outsider'] as const)('stops %s creating a recipe', async (name) => {
    const error = await saveError(actors[name], { title: 'Not allowed' });
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(0);
  });

  it.each(['outsider'] as const)(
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
    ['an unknown role', { title: 'x', role: 'sometimes' }, INVALID_TEXT_REPRESENTATION],
    ['an unknown status', { title: 'x', status: 'gone' }, INVALID_TEXT_REPRESENTATION],
  ])('rejects %s on create', async (_label, recipe, code) => {
    expect((await saveError(actors.editor, recipe)).code).toBe(code);
    const { rows } = await db.query('select 1 from public.recipes');
    expect(rows).toHaveLength(0);
  });

  it('rejects a bad value on update and leaves the recipe', async () => {
    const id = await save(actors.editor, { title: 'Fine', servings: 3 });
    const error = await saveError(actors.editor, { id, title: 'Fine', servings: 0 });
    expect(error.code).toBe(CHECK_VIOLATION);
    expect(await recipeRow(id)).toMatchObject({ servings: 3 });
  });

  it.each([[4], [0], [9], ['four'], [null]])(
    'ignores a rating key of %j on create and update',
    async (rating) => {
      const id = await save(actors.editor, { title: 'Rated', rating });
      await save(actors.editor, { id, title: 'Rated again', rating });
      const row = await recipeRow(id);
      expect(row).toMatchObject({ title: 'Rated again' });
      expect(row).not.toHaveProperty('rating');
    },
  );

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

describe('save_recipe keeps line fixes', () => {
  // What the app sends for a line it reads afresh: the parser's reading,
  // unmatched and flagged. First save and later saves differ, so a line that
  // took the new reading can be told from one that kept the old one.
  const firstReading = { quantity: 2, unit: 'cup', needs_review: true };
  const newReading = { quantity: 7, unit: 'g', needs_review: true };

  const toLines = (texts: string[], reading: object): IngredientInput[] =>
    texts.map((text, index) => ({ position: index, original_text: text, ...reading }));

  const correction = JSON.stringify({ parsed: {}, parser_version: '4', flag_reasons: [] });

  async function lineIds(recipeId: string): Promise<string[]> {
    const { rows } = await db.query<{ id: string }>(
      'select id from public.recipe_ingredients where recipe_id = $1 order by position',
      [recipeId],
    );
    return rows.map((row) => row.id);
  }

  /** "Fix reading" on a line, with an amount that names the old position. */
  async function fixReading(lineId: string, oldIndex: number): Promise<void> {
    await queryAs(
      db,
      actors.editor,
      'select public.fix_ingredient_line($1, $2::jsonb, $3::jsonb)',
      [
        lineId,
        JSON.stringify({
          quantity: oldIndex + 3,
          unit: 'tbsp',
          canonical_ingredient_id: ids.canonical,
          note: `fixed ${oldIndex}`,
        }),
        correction,
      ],
    );
  }

  async function readings(recipeId: string) {
    const { rows } = await db.query<{
      original_text: string;
      quantity: string | null;
      unit: string | null;
      note: string | null;
      canonical_ingredient_id: string | null;
      needs_review: boolean;
      fixed: boolean;
    }>(
      `select original_text, quantity, unit, note, canonical_ingredient_id, needs_review,
              fixed_at is not null as fixed
       from public.recipe_ingredients where recipe_id = $1 order by position`,
      [recipeId],
    );
    return rows;
  }

  const kept = (text: string, oldIndex: number) => ({
    original_text: text,
    quantity: String(oldIndex + 3),
    unit: 'tbsp',
    note: `fixed ${oldIndex}`,
    canonical_ingredient_id: ids.canonical,
    needs_review: false,
    fixed: true,
  });
  const fresh = (text: string) => ({
    original_text: text,
    quantity: '7',
    unit: 'g',
    note: null,
    canonical_ingredient_id: null,
    needs_review: true,
    fixed: false,
  });

  // [label, first lines, old positions fixed, recipe change, new lines,
  //  expected: an old position whose fix the new line keeps, or "new"]
  it.each<[string, string[], number[], object, string[], (number | 'new')[]]>([
    [
      'keeps a fixed line when the title changes',
      ['1 onion', '2 cups flour'],
      [1],
      { title: 'New title' },
      ['1 onion', '2 cups flour'],
      ['new', 1],
    ],
    [
      'keeps a fixed line when a line is added above it',
      ['1 onion', '2 cups flour'],
      [1],
      {},
      ['salt', '1 onion', '2 cups flour'],
      ['new', 'new', 1],
    ],
    [
      'drops a fixed line whose text changed',
      ['1 onion', '2 cups flour'],
      [1],
      {},
      ['1 onion', '3 cups flour'],
      ['new', 'new'],
    ],
    [
      'keeps the fixes of two lines with the same text in order',
      ['salt', 'pepper', 'salt'],
      [0, 2],
      {},
      ['salt', 'pepper', 'salt'],
      [0, 'new', 2],
    ],
    [
      'counts unfixed lines with the same text when matching',
      ['salt', 'pepper', 'salt'],
      [2],
      {},
      ['salt', 'salt'],
      ['new', 2],
    ],
    [
      'gives an unfixed line the new reading',
      ['1 onion', '2 cups flour'],
      [0],
      {},
      ['1 onion', '2 cups flour'],
      [0, 'new'],
    ],
    [
      'drops the fix of a removed duplicate from the end',
      ['salt', 'salt'],
      [0, 1],
      {},
      ['salt'],
      [0],
    ],
  ])('%s', async (_label, first, fixed, change, next, expected) => {
    const id = await save(actors.editor, { title: 'Soup' }, toLines(first, firstReading));
    const oldIds = await lineIds(id);
    for (const index of fixed) await fixReading(oldIds[index]!, index);

    await save(actors.editor, { title: 'Soup', ...change, id }, toLines(next, newReading));

    expect(await readings(id)).toEqual(
      next.map((text, index) => {
        const from = expected[index]!;
        return from === 'new' ? fresh(text) : kept(text, from);
      }),
    );
  });

  it('keeps the fix through save_recipe_recording_edits', async () => {
    const id = await save(actors.editor, { title: 'Soup' }, toLines(['a', 'b'], firstReading));
    const [first, second] = await lineIds(id);
    await fixReading(second!, 1);
    await queryAs(
      db,
      actors.editor,
      'select public.save_recipe_recording_edits($1::jsonb, $2::jsonb, $3::jsonb)',
      [
        JSON.stringify({ title: 'Soup', id }),
        JSON.stringify(toLines(['a edited', 'b'], newReading)),
        JSON.stringify([
          { line_id: first, original_text: 'a', parsed: {}, parser_version: '4', flag_reasons: [] },
        ]),
      ],
    );
    expect(await readings(id)).toEqual([fresh('a edited'), kept('b', 1)]);
  });

  async function fixedAt(lineId: string): Promise<Date | null> {
    const { rows } = await db.query<{ fixed_at: Date | null }>(
      'select fixed_at from public.recipe_ingredients where id = $1',
      [lineId],
    );
    return rows[0]!.fixed_at;
  }

  const recordSql = (kind: string) =>
    `select public.record_line_correction($1, '${kind}', '{}'::jsonb, null, '4', '{}')`;

  // [label, SQL run on a fresh line, fixed_at afterwards is set]
  it.each<[string, string, unknown[], boolean]>([
    [
      'fix_ingredient_line sets it',
      'select public.fix_ingredient_line($1, $2::jsonb, $3::jsonb)',
      [JSON.stringify({ quantity: 1 }), correction],
      true,
    ],
    [
      'resolve_ingredient_line sets it',
      'select public.resolve_ingredient_line($1, $2, null)',
      [ids.canonical],
      true,
    ],
    [
      'match_ingredient_line sets it',
      `select public.match_ingredient_line($1, $2, null, 'matched_ingredient', $3::jsonb)`,
      [ids.canonical, correction],
      true,
    ],
    ['confirmed_right sets it', recordSql('confirmed_right'), [], true],
    ['reported_wrong leaves it null', recordSql('reported_wrong'), [], false],
    ['fixed_reading alone leaves it null', recordSql('fixed_reading'), [], false],
  ])('%s', async (_label, sql, params, isSet) => {
    const id = await save(actors.editor, { title: 'Soup' }, toLines(['a'], firstReading));
    const [line] = await lineIds(id);
    expect(await fixedAt(line!)).toBeNull();
    await queryAs(db, actors.editor, sql, [line, ...params]);
    if (isSet) expect(await fixedAt(line!)).toBeInstanceOf(Date);
    else expect(await fixedAt(line!)).toBeNull();
  });

  it('keeps a line marked "Looks right" and its cleared flag', async () => {
    const id = await save(actors.editor, { title: 'Soup' }, toLines(['a'], firstReading));
    const [line] = await lineIds(id);
    await queryAs(db, actors.editor, recordSql('confirmed_right'), [line]);
    await save(actors.editor, { title: 'Soup', id }, toLines(['a'], newReading));
    expect(await readings(id)).toEqual([
      {
        original_text: 'a',
        quantity: '2',
        unit: 'cup',
        note: null,
        canonical_ingredient_id: null,
        needs_review: false,
        fixed: true,
      },
    ]);
  });

  it('clears the fix when a line is reported wrong, so the next save reads it afresh', async () => {
    const id = await save(actors.editor, { title: 'Soup' }, toLines(['a'], firstReading));
    const [line] = await lineIds(id);
    await fixReading(line!, 0);
    await queryAs(db, actors.editor, recordSql('reported_wrong'), [line]);
    expect(await fixedAt(line!)).toBeNull();
    await save(actors.editor, { title: 'Soup', id }, toLines(['a'], newReading));
    expect(await readings(id)).toEqual([fresh('a')]);
  });

  describe('a line reported wrong', () => {
    // The parser's reading with no flag, so only a kept report can flag it.
    const unflagged = { quantity: 2, unit: 'cup', needs_review: false };
    const unflaggedNew = { quantity: 7, unit: 'g', needs_review: false };

    type Step = 'report' | 'confirm' | 'fix' | 'save';

    async function run(id: string, step: Step): Promise<void> {
      const [line] = await lineIds(id);
      if (step === 'report') await queryAs(db, actors.editor, recordSql('reported_wrong'), [line]);
      if (step === 'confirm')
        await queryAs(db, actors.editor, recordSql('confirmed_right'), [line]);
      if (step === 'fix') await fixReading(line!, 0);
      if (step === 'save')
        await save(actors.editor, { title: 'Soup', id }, toLines(['a'], unflaggedNew));
    }

    const parsed = (text: string, needsReview: boolean) => ({
      original_text: text,
      quantity: '7',
      unit: 'g',
      note: null,
      canonical_ingredient_id: null,
      needs_review: needsReview,
      fixed: false,
    });

    // [label, first flag from the parser, steps on line "a", new text, expected]
    it.each<[string, boolean, Step[], string, object]>([
      ['stays flagged after a title-only save', false, ['report'], 'a', parsed('a', true)],
      ['stays flagged after two saves', false, ['report', 'save'], 'a', parsed('a', true)],
      [
        'takes the new flag when it was only flagged by the parser',
        true,
        [],
        'a',
        parsed('a', false),
      ],
      [
        'takes the parser reading and flag when its text changed',
        false,
        ['report'],
        'a2',
        parsed('a2', false),
      ],
      [
        'keeps its kept reading when confirmed right after the report',
        false,
        ['report', 'confirm'],
        'a',
        {
          original_text: 'a',
          quantity: '2',
          unit: 'cup',
          note: null,
          canonical_ingredient_id: null,
          needs_review: false,
          fixed: true,
        },
      ],
      [
        'keeps its kept reading when fixed after the report',
        false,
        ['report', 'fix'],
        'a',
        kept('a', 0),
      ],
    ])('%s', async (_label, firstFlag, steps, text, expected) => {
      const id = await save(
        actors.editor,
        { title: 'Soup' },
        toLines(['a'], { ...unflagged, needs_review: firstFlag }),
      );
      for (const step of steps) await run(id, step);

      await save(actors.editor, { title: 'New title', id }, toLines([text], unflaggedNew));

      expect(await readings(id)).toEqual([expected]);
    });

    it('keeps only the reported one of two lines with the same text flagged', async () => {
      const id = await save(actors.editor, { title: 'Soup' }, toLines(['salt', 'salt'], unflagged));
      const [, second] = await lineIds(id);
      await queryAs(db, actors.editor, recordSql('reported_wrong'), [second]);

      await save(actors.editor, { title: 'Soup', id }, toLines(['salt', 'salt'], unflaggedNew));

      expect(await readings(id)).toEqual([parsed('salt', false), parsed('salt', true)]);
    });
  });

  it('keeps the correction record, unlinked, when the line is replaced', async () => {
    const id = await save(actors.editor, { title: 'Soup' }, toLines(['a'], firstReading));
    const [line] = await lineIds(id);
    await fixReading(line!, 0);
    await save(actors.editor, { title: 'Soup', id }, toLines(['a'], newReading));
    const [newLine] = await lineIds(id);
    expect(newLine).not.toBe(line);
    const { rows } = await db.query(
      'select recipe_id, recipe_ingredient_id, original_text, kind from public.parse_corrections',
    );
    expect(rows).toEqual([
      { recipe_id: id, recipe_ingredient_id: null, original_text: 'a', kind: 'fixed_reading' },
    ]);
  });

  it('leaves attention items on the recipe alone', async () => {
    const id = await save(actors.editor, { title: 'Soup' }, toLines(['a'], firstReading));
    await db.query(
      `insert into public.attention_items (kind, summary, recipe_id) values ('other', 'Look', $1)`,
      [id],
    );
    await save(actors.editor, { title: 'Soup', id }, toLines(['a'], newReading));
    const { rows } = await db.query('select recipe_id from public.attention_items');
    expect(rows).toEqual([{ recipe_id: id }]);
  });

  it('adds fixed_at as a nullable column with no default', async () => {
    const { rows } = await db.query(
      `select is_nullable, column_default, data_type from information_schema.columns
       where table_schema = 'public' and table_name = 'recipe_ingredients'
         and column_name = 'fixed_at'`,
    );
    expect(rows).toEqual([
      { is_nullable: 'YES', column_default: null, data_type: 'timestamp with time zone' },
    ]);
  });
});

describe('save_recipe stores item and flag_only_unmatched (issue #128)', () => {
  const stored = async (recipeId: string) =>
    (
      await db.query(
        `select item, flag_only_unmatched, needs_review, fixed_at is not null as fixed
         from public.recipe_ingredients where recipe_id = $1`,
        [recipeId],
      )
    ).rows;
  const lineSql = (kind: string) =>
    `select public.record_line_correction(id, '${kind}', '{}'::jsonb, null, '4', '{}')
     from public.recipe_ingredients where recipe_id = $1`;

  it.each<[string, Partial<IngredientInput>, unknown, boolean]>([
    ['nothing when the keys are missing', {}, null, false],
    [
      'the item lowercase with spaces collapsed',
      { item: '  Kosher   Salt ' },
      'kosher salt',
      false,
    ],
    ['null for a blank item', { item: '   ' }, null, false],
    ['the flag reason as given', { item: 'salt', flag_only_unmatched: true }, 'salt', true],
  ])('stores %s', async (_label, keys, item, only) => {
    const id = await save(actors.editor, { title: 'Soup' }, [
      { original_text: '1 tsp salt', needs_review: true, ...keys },
    ]);
    expect(await stored(id)).toEqual([
      { item, flag_only_unmatched: only, needs_review: true, fixed: false },
    ]);
  });

  // A kept line keeps its reading and flag, but item and flag_only_unmatched
  // describe the parse of the text, so they come from the caller.
  it.each<[string, string, boolean, boolean]>([
    ['a line marked "Looks right"', 'confirmed_right', false, true],
    ['a line reported wrong', 'reported_wrong', true, false],
  ])('fills them on %s when saved again', async (_label, kind, needsReview, fixed) => {
    const line = { original_text: '1 tsp salt', needs_review: true };
    const id = await save(actors.editor, { title: 'Soup' }, [line]);
    await queryAs(db, actors.editor, lineSql(kind), [id]);
    await save(actors.editor, { title: 'Soup', id }, [
      { ...line, item: 'salt', flag_only_unmatched: true },
    ]);
    expect(await stored(id)).toEqual([
      { item: 'salt', flag_only_unmatched: true, needs_review: needsReview, fixed },
    ]);
  });

  it('adds the columns: item nullable, flag_only_unmatched not null, default false', async () => {
    const { rows } = await db.query(
      `select column_name, is_nullable, column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'recipe_ingredients'
         and column_name in ('item', 'flag_only_unmatched') order by column_name`,
    );
    expect(rows).toEqual([
      { column_name: 'flag_only_unmatched', is_nullable: 'NO', column_default: 'false' },
      { column_name: 'item', is_nullable: 'YES', column_default: null },
    ]);
  });
});
