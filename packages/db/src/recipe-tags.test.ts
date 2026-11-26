import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const CHECK_VIOLATION = '23514';
const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_TEXT_REPRESENTATION = '22P02';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
} satisfies Record<string, Actor>;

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

function dbError(error: unknown): { code: string; message: string } {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return error as { code: string; message: string };
  }
  throw error;
}

async function errorOf(run: () => Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await run();
  } catch (error) {
    return dbError(error);
  }
  throw new Error('expected the statement to fail');
}

/** Call save_recipe as an actor with no ingredient lines. Returns the id. */
async function save(actor: Actor, recipe: Record<string, unknown>): Promise<string> {
  const { rows } = await queryAs<{ id: string }>(
    db,
    actor,
    'select public.save_recipe($1::jsonb, $2::jsonb) as id',
    [JSON.stringify(recipe), '[]'],
  );
  return rows[0]!.id;
}

async function tagsOf(id: string): Promise<string[]> {
  const { rows } = await db.query<{ tags: string[] }>(
    'select tags from public.recipes where id = $1',
    [id],
  );
  return rows[0]!.tags;
}

const twenty = Array.from({ length: 20 }, (_, n) => `tag ${n}`);

describe('is_tag_set()', () => {
  it.each<[string, string[] | null, boolean]>([
    ['an empty list', [], true],
    ['one tag', ['soup'], true],
    ['words with a space', ['main dish', 'soup'], true],
    ['letters with accents', ['crème brûlée'], true],
    ['40 characters', ['a'.repeat(40)], true],
    ['40 characters with an emoji', [`${'a'.repeat(39)}\u{1f372}`], true],
    ['20 tags', twenty, true],
    ['21 tags', [...twenty, 'one more'], false],
    ['41 characters', ['a'.repeat(41)], false],
    ['an empty tag', [''], false],
    ['capitals', ['Soup'], false],
    ['a space at the start', [' soup'], false],
    ['a space at the end', ['soup '], false],
    ['a comma', ['soup,stew'], false],
    ['a tab', ['soup\tstew'], false],
    ['a line break', ['soup\nstew'], false],
    ['a repeat', ['soup', 'stew', 'soup'], false],
    ['a null element', ['soup', null as unknown as string], false],
    ['null', null, false],
  ])('for %s returns %s', async (_name, tags, expected) => {
    const { rows } = await db.query<{ ok: boolean }>('select public.is_tag_set($1::text[]) as ok', [
      tags,
    ]);
    expect(rows[0]!.ok).toBe(expected);
  });

  it('refuses a two-dimensional array', async () => {
    const { rows } = await db.query<{ ok: boolean }>(
      `select public.is_tag_set('{{a,b},{c,d}}'::text[]) as ok`,
    );
    expect(rows[0]!.ok).toBe(false);
  });

  it('is immutable with a fixed search path', async () => {
    const { rows } = await db.query<{ provolatile: string; proconfig: string[] }>(
      `select provolatile, proconfig from pg_proc where proname = 'is_tag_set'`,
    );
    expect(rows).toEqual([{ provolatile: 'i', proconfig: ['search_path=""'] }]);
  });

  it('limits execute to the signed-in role', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role, has_function_privilege(r, 'public.is_tag_set(text[])', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });
});

describe('recipes.tags', () => {
  it('defaults to an empty list and is not null', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.recipes (title) values ('Plain') returning id`,
    );
    expect(await tagsOf(rows[0]!.id)).toEqual([]);
    const error = await errorOf(() =>
      db.query(`insert into public.recipes (title, tags) values ('Null', null)`),
    );
    expect(error.code).toBe('23502');
  });

  it('refuses bad tags written directly by an editor', async () => {
    const error = await errorOf(() =>
      queryAs(
        db,
        actors.editor,
        `insert into public.recipes (title, tags) values ('Bad', '{Soup}')`,
      ),
    );
    expect(error.code).toBe(CHECK_VIOLATION);
  });

  it('refuses bad tags written directly by the owner', async () => {
    const error = await errorOf(() =>
      db.query(`insert into public.recipes (title, tags) values ('Bad', '{Soup}')`),
    );
    expect(error.code).toBe(CHECK_VIOLATION);
  });

  it('has a GIN index', async () => {
    const { rows } = await db.query<{ indexdef: string }>(
      `select indexdef from pg_indexes where schemaname = 'public' and indexname = 'recipes_tags_idx'`,
    );
    expect(rows[0]!.indexdef).toMatch(/USING gin \(tags\)/);
  });
});

describe('save_recipe tags', () => {
  it.each(['admin', 'editor'] as const)('lets %s create a recipe with tags', async (name) => {
    const id = await save(actors[name], { title: 'Soup', tags: ['soup', 'weeknight'] });
    expect(await tagsOf(id)).toEqual(['soup', 'weeknight']);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ['no tags key', {}, []],
    ['null tags', { tags: null }, []],
    ['an empty list', { tags: [] }, []],
  ])('on create with %s stores %j', async (_name, extra, expected) => {
    const id = await save(actors.editor, { title: 'Soup', ...extra });
    expect(await tagsOf(id)).toEqual(expected);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ['no tags key keeps them', {}, ['soup', 'stew']],
    ['null tags keeps them', { tags: null }, ['soup', 'stew']],
    ['an empty list clears them', { tags: [] }, []],
    ['new tags replace them', { tags: ['bake'] }, ['bake']],
  ])('on update, %s', async (_name, extra, expected) => {
    const id = await save(actors.editor, { title: 'Soup', tags: ['soup', 'stew'] });
    await save(actors.editor, { id, title: 'Soup again', ...extra });
    expect(await tagsOf(id)).toEqual(expected);
  });

  it.each<[string, unknown, string]>([
    ['capitals', ['Soup'], CHECK_VIOLATION],
    ['21 tags', [...twenty, 'more'], CHECK_VIOLATION],
    ['a repeat', ['soup', 'soup'], CHECK_VIOLATION],
    ['a comma', ['a,b'], CHECK_VIOLATION],
    ['text, not a list', 'soup', INVALID_TEXT_REPRESENTATION],
  ])('refuses %s and keeps the old tags', async (_name, tags, code) => {
    const id = await save(actors.editor, { title: 'Soup', tags: ['soup'] });
    const error = await errorOf(() => save(actors.editor, { id, title: 'Changed', tags }));
    expect(error.code).toBe(code);
    expect(await tagsOf(id)).toEqual(['soup']);
  });

  it('stops a non-member and anon', async () => {
    const outsider = await errorOf(() => save(actors.outsider, { title: 'x', tags: ['a'] }));
    expect(outsider.code).toBe(INSUFFICIENT_PRIVILEGE);
    const signedOut = await errorOf(() => save(anon, { title: 'x', tags: ['a'] }));
    expect(signedOut.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('recipe_list tags', () => {
  const ORDER = 'order by updated_at desc, id';

  /** 300 made-up recipes. Every third is tagged soup; every fifth, quick. */
  async function addRecipes() {
    await db.query(
      `insert into public.recipes (title, tags, updated_at)
       select
         (array['Leek', 'Bean', 'Pea'])[1 + n % 3] || ' ' || n,
         array_remove(array[
           case when n % 3 = 0 then 'soup' end,
           case when n % 5 = 0 then 'quick' end
         ], null),
         timestamptz '2026-11-01' + (n / 50) * interval '1 day'
       from generate_series(0, 299) as n`,
    );
  }

  /** The list's tag filter, as PostgREST sends `tags=cs.{"<tag>"}`. */
  async function list(where: string, params: unknown[], limit?: number) {
    const { rows } = await queryAs<{ id: string }>(
      db,
      actors.editor,
      `select id from public.recipe_list where ${where} ${ORDER}${limit ? ` limit ${limit}` : ''}`,
      params,
    );
    return rows.map((row) => row.id);
  }

  it('has tags after search_text', async () => {
    const { rows } = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'recipe_list' order by ordinal_position`,
    );
    const names = rows.map((row) => row.column_name);
    const at = names.indexOf('search_text');
    expect(names.slice(at, at + 2)).toEqual(['search_text', 'tags']);
  });

  it('stays security_invoker and readable by authenticated only', async () => {
    const { rows } = await db.query<{ options: string[] }>(
      `select reloptions as options from pg_class where oid = 'public.recipe_list'::regclass`,
    );
    expect(rows[0]!.options).toContain('security_invoker=true');
    for (const actor of [anon, service]) {
      const error = await errorOf(() => queryAs(db, actor, 'select tags from public.recipe_list'));
      expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
    expect(await list('true', [])).toEqual([]);
  });

  it.each<[string, string, unknown[], number]>([
    ['a tag', `tags @> $1::text[]`, [['soup']], 100],
    ['two tags', `tags @> $1::text[]`, [['soup', 'quick']], 20],
    ['a tag no recipe has', `tags @> $1::text[]`, [['stew']], 0],
    [
      'a tag and a search',
      `tags @> $1::text[] and search_text ilike $2`,
      [['soup'], '%leek%'],
      100,
    ],
    [
      'a tag and a search word',
      `tags @> $1::text[] and search_text ilike $2`,
      [['soup'], '%bean%'],
      0,
    ],
    [
      'a tag and a title word',
      `tags @> $1::text[] and search_text ilike $2`,
      [['quick'], '%pea%'],
      20,
    ],
  ])('filters by %s', async (_name, where, params, count) => {
    await addRecipes();
    expect(await list(where, params)).toHaveLength(count);
  });

  it('pages through a tag filter with a search, each match once in order', async () => {
    await addRecipes();
    const where = `tags @> $1::text[] and search_text ilike $2`;
    const params = [['quick'], '%e%'];
    const all = await list(where, params);
    expect(all.length).toBeGreaterThan(40);
    let previous: string[] = [];
    for (let limit = 20; ; limit += 20) {
      const page = await list(where, params, limit + 1);
      const shown = page.slice(0, limit);
      expect(shown.slice(0, previous.length)).toEqual(previous);
      previous = shown;
      if (page.length <= limit) break;
    }
    expect(previous).toEqual(all);
  });

  it.each<[string, string, string]>([
    ['the word null', 'null', '{"null"}'],
    ['quotes', 'say "when"', '{"say \\"when\\""}'],
    ['braces and a backslash', '{a}\\b', '{"{a}\\\\b"}'],
  ])('matches a tag with %s when the element is quoted', async (_name, tag, literal) => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.recipes (title, tags) values ('Odd', $1::text[]) returning id`,
      [[tag]],
    );
    expect(await list(`tags @> $1::text::text[]`, [literal])).toEqual([rows[0]!.id]);
  });

  it('shows a non-member nothing', async () => {
    await addRecipes();
    const { rows } = await queryAs(
      db,
      actors.outsider,
      `select id from public.recipe_list where tags @> '{soup}'`,
    );
    expect(rows).toEqual([]);
  });
});
