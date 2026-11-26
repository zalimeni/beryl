import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { createAuthUser, queryAs, user } from './rls';

// Re-importing a recipe that is already saved replaces it through the
// ordinary save_recipe, keeping the recipe's id. These tests pin what that
// path does in the database: the recipe row keeps its links (plan, cooked
// log), its old lines and their To fix flags go, reviewed_at stays as it
// was (that is how an edit is told from an import), and no correction is
// recorded for the new lines. Titles and lines are neutral test inputs.

const ids = {
  editor: '00000000-0000-4000-8000-00000000000e',
  canonical: '20000000-0000-4000-8000-000000000001',
};
const editor = user(ids.editor);

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, ids.editor);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.canonical_ingredients cascade');
  await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [ids.editor]);
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'water')`, [
    ids.canonical,
  ]);
});

afterAll(async () => {
  await db.close();
});

const line = (original_text: string, over: Record<string, unknown> = {}) => ({
  original_text,
  needs_review: false,
  ...over,
});

async function save(
  recipe: Record<string, unknown>,
  ingredients: Array<Record<string, unknown>>,
): Promise<string> {
  const result = await queryAs<{ id: string }>(
    db,
    editor,
    'select public.save_recipe($1::jsonb, $2::jsonb) as id',
    [JSON.stringify(recipe), JSON.stringify(ingredients)],
  );
  return result.rows[0]!.id;
}

const recipeRow = async (id: string) =>
  (
    await db.query<{
      title: string;
      notes: string | null;
      status: string;
      reviewed_at: string | null;
      created_at: string;
      edited: boolean;
    }>(
      `select title, notes, status, reviewed_at::text, created_at::text,
              coalesce(reviewed_at > created_at, false) as edited
         from public.recipes where id = $1`,
      [id],
    )
  ).rows[0]!;

const lineTexts = async (id: string) =>
  (
    await db.query<{ original_text: string }>(
      'select original_text from public.recipe_ingredients where recipe_id = $1 order by position',
      [id],
    )
  ).rows.map((row) => row.original_text);

const count = async (sql: string, params: unknown[] = []) =>
  (await db.query<{ n: number }>(sql, params)).rows[0]!.n;

describe('replacing an imported recipe with save_recipe', () => {
  it('keeps the recipe, its plan entries and cooked log, and swaps title, lines, and the To fix flags', async () => {
    const id = await save({ title: 'Old', status: 'to_try', notes: 'Mine', reviewed: false }, [
      line('1 pint milk', { needs_review: true }),
      line('a thing'),
    ]);
    await db.query(`insert into public.plan_entries (planned_on, recipe_id) values ($1, $2)`, [
      '2026-11-20',
      id,
    ]);
    await db.query(`insert into public.cooked_meals (cooked_on, recipe_id) values ($1, $2)`, [
      '2026-11-19',
      id,
    ]);
    expect(await count('select count(*)::int as n from public.lines_to_fix')).toBe(1);

    const again = await save(
      { id, title: 'New', notes: 'Mine', status: 'to_try', reviewed: false },
      [line('1 cup water', { canonical_ingredient_id: ids.canonical })],
    );

    expect(again).toBe(id);
    expect(await recipeRow(id)).toMatchObject({ title: 'New', notes: 'Mine', status: 'to_try' });
    expect(await lineTexts(id)).toEqual(['1 cup water']);
    expect(await count('select count(*)::int as n from public.lines_to_fix')).toBe(0);
    expect(
      await count('select count(*)::int as n from public.plan_entries where recipe_id = $1', [id]),
    ).toBe(1);
    expect(
      await count('select count(*)::int as n from public.cooked_meals where recipe_id = $1', [id]),
    ).toBe(1);
    expect(await count('select count(*)::int as n from public.recipes')).toBe(1);
  });

  it.each<[string, boolean]>([
    ['a bulk import is not edited until someone saves it', false],
    ['a link import saved once in the editor is not edited', true],
  ])('%s, and a replace does not make it edited', async (_name, reviewed) => {
    const id = await save({ title: 'Soup', reviewed }, [line('1 cup water')]);
    const before = await recipeRow(id);
    expect(before.edited).toBe(false);
    await save({ id, title: 'Soup, again', reviewed: false }, [line('2 cups water')]);
    const after = await recipeRow(id);
    expect(after.reviewed_at).toBe(before.reviewed_at);
    expect(after.edited).toBe(false);
  });

  it('an editor save after the import makes the recipe edited', async () => {
    const id = await save({ title: 'Soup', reviewed: true }, [line('1 cup water')]);
    expect((await recipeRow(id)).edited).toBe(false);
    await save({ id, title: 'Soup', reviewed: true }, [line('1 cup water')]);
    expect((await recipeRow(id)).edited).toBe(true);
  });

  it('a fixed line shows as a correction and a fixed_at, which is how work in To fix is found', async () => {
    const id = await save({ title: 'Soup', reviewed: false }, [
      line('1 cup water', { needs_review: true }),
    ]);
    const lineId = (
      await db.query<{ id: string }>(
        'select id from public.recipe_ingredients where recipe_id = $1',
        [id],
      )
    ).rows[0]!.id;
    await queryAs(db, editor, `select public.fix_ingredient_line($1, $2::jsonb, $3::jsonb)`, [
      lineId,
      JSON.stringify({ quantity: 1, unit: 'cup', canonical_ingredient_id: ids.canonical }),
      JSON.stringify({ parsed: { item: 'water' }, parser_version: '2', flag_reasons: ['x'] }),
    ]);
    expect(
      await count('select count(*)::int as n from public.parse_corrections where recipe_id = $1', [
        id,
      ]),
    ).toBe(1);
    expect(
      await count(
        'select count(*)::int as n from public.recipe_ingredients where recipe_id = $1 and fixed_at is not null',
        [id],
      ),
    ).toBe(1);
  });

  it('records no correction for the new lines of a replace', async () => {
    const id = await save({ title: 'Soup', reviewed: false }, [line('1 cup water')]);
    await save({ id, title: 'Soup', reviewed: false }, [line('2 cups water')]);
    expect(await count('select count(*)::int as n from public.parse_corrections')).toBe(0);
  });
});
