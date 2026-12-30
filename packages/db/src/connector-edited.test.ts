// A recipe the connector added or changed counts as edited (recipes.edited_at),
// so a re-share asks, a bulk import asks, and undoing an import keeps it.

import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const EDITOR = '00000000-0000-4000-8000-00000000000e';
const RECIPE = '10000000-0000-4000-8000-000000000001';
const RUN = '20000000-0000-4000-8000-000000000001';

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, EDITOR);
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.import_runs cascade;');
  await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [EDITOR]);
  await db.query(
    `insert into public.recipes (id, title, steps, tags) values ($1, 'Soup', '{Boil.}', '{bad title,quick}')`,
    [RECIPE],
  );
});

const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;

const update = (change: object) =>
  queryAs<{ result: { tag_removed: boolean; old: object; new: object }[] }>(
    db,
    user(EDITOR),
    'select public.connector_update_recipes($1::jsonb) as result',
    [JSON.stringify([{ id: RECIPE, ...change }])],
  );

const state = async () =>
  one<{ edited: boolean; marked: boolean; reviewed: boolean; tags: string[] }>(
    `select public.recipe_is_edited(id) as edited, edited_at is not null as marked,
            reviewed_at is not null as reviewed, tags
     from public.recipes where id = $1`,
    [RECIPE],
  );

/** Logs the recipe as created by an import run. */
async function inRun(recipeId: string) {
  await db.query(
    `insert into public.import_runs (id, source, label, created_by) values ($1, 'paprika', 'x', $2)`,
    [RUN, EDITOR],
  );
  await db.query(
    `insert into public.import_run_recipes (run_id, recipe_id, last_run_id, kind)
     values ($1, $2, $1, 'created')`,
    [RUN, recipeId],
  );
}

const runState = async () =>
  (await db.query<{ state: string }>('select state from public.import_run_state($1)', [RUN])).rows;

const undo = () => queryAs(db, user(EDITOR), 'select public.undo_import_run($1) as result', [RUN]);

describe('connector_update_recipes and edited_at', () => {
  it.each([
    ['a title', { title: 'Leek soup' }, true],
    ['notes', { notes: 'x' }, true],
    ['a time', { active_minutes: 5 }, true],
    ['the status only', { status: 'keep' }, false],
    ['the same title', { title: 'Soup' }, false],
    ['removing a tag it lacks', { remove_tag: 'nope' }, false],
    ['removing a tag it has', { remove_tag: 'quick' }, true],
  ])('after %s: edited %s', async (_name, change, edited) => {
    await update(change);
    expect(await state()).toMatchObject({ edited, marked: edited, reviewed: false });
  });

  it('drops one tag with the title, and reports it', async () => {
    const { rows } = await update({ title: 'Leek soup', remove_tag: 'bad title' });
    expect(rows[0]!.result[0]).toMatchObject({
      tag_removed: true,
      old: { title: 'Soup', tags: ['bad title', 'quick'] },
      new: { title: 'Leek soup', tags: ['quick'] },
    });
    expect((await state()).tags).toEqual(['quick']);
    const again = await update({ title: 'Leek soup', remove_tag: 'bad title' });
    expect(again.rows[0]!.result[0]).toMatchObject({
      tag_removed: false,
      new: { title: 'Leek soup' },
    });
    expect(again.rows[0]!.result[0]!.new).not.toHaveProperty('tags');
  });

  it('keeps an edited recipe when its import is undone', async () => {
    await inRun(RECIPE);
    expect(await runState()).toEqual([{ state: 'untouched' }]);
    await update({ title: 'Leek soup' });
    expect(await runState()).toEqual([{ state: 'edited' }]);
    await undo();
    expect(await one('select title from public.recipes where id = $1', [RECIPE])).toEqual({
      title: 'Leek soup',
    });
  });
});

const create = (recipe: object, as = user(EDITOR)) =>
  queryAs<{ id: string }>(
    db,
    as,
    'select public.connector_create_recipe($1::jsonb, $2::jsonb) as id',
    [JSON.stringify(recipe), '[]'],
  );

describe('connector_create_recipe', () => {
  it('adds a new, unreviewed, edited recipe, whatever id and reviewed say', async () => {
    const { rows } = await create({ id: RECIPE, title: 'New', steps: ['Mix.'], reviewed: true });
    const id = rows[0]!.id;
    expect(id).not.toBe(RECIPE);
    expect(
      await one(
        `select title, reviewed_at, edited_at is not null as marked,
                public.recipe_is_edited(id) as edited
         from public.recipes where id = $1`,
        [id],
      ),
    ).toEqual({ title: 'New', reviewed_at: null, marked: true, edited: true });
    expect(await one('select title from public.recipes where id = $1', [RECIPE])).toEqual({
      title: 'Soup',
    });
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('is not executable by %s', async (_name, as) => {
    await expect(create({ title: 'x' }, as)).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});
