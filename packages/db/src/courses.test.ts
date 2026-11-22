import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { COURSE_SYNONYMS, RECIPE_COURSES } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb, migrationsDir } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const CHECK_VIOLATION = '23514';
const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_TEXT_REPRESENTATION = '22P02';

const MIGRATION = '20261122020000_recipe_courses.sql';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
} satisfies Record<string, Actor>;

let db: PGlite;
let migrationSql: string;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
  migrationSql = await readFile(join(migrationsDir, MIGRATION), 'utf8');
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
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

async function coursesOf(id: string): Promise<string[]> {
  const { rows } = await db.query<{ courses: string[] }>(
    'select courses::text[] as courses from public.recipes where id = $1',
    [id],
  );
  return rows[0]!.courses;
}

/** The one-off data step, cut out of the migration so the test runs the real text. */
function dataStep(): string {
  const start = migrationSql.indexOf('with synonym (word, course) as');
  const endMarker = 'where rec.id = found.id;';
  const end = migrationSql.indexOf(endMarker);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return migrationSql.slice(start, end + endMarker.length);
}

describe('recipe_course and recipes.courses', () => {
  it('has the eight courses in order', async () => {
    const { rows } = await db.query<{ enumlabel: string }>(
      `select enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
       where t.typname = 'recipe_course' order by enumsortorder`,
    );
    expect(rows.map((row) => row.enumlabel)).toEqual([...RECIPE_COURSES]);
  });

  it('defaults to an empty list and is not null', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.recipes (title) values ('Plain') returning id`,
    );
    expect(await coursesOf(rows[0]!.id)).toEqual([]);
    const error = await errorOf(() =>
      db.query(`insert into public.recipes (title, courses) values ('Null', null)`),
    );
    expect(error.code).toBe('23502');
  });

  it('accepts several courses', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.recipes (title, courses) values ('Soup', '{main,side}') returning id`,
    );
    expect(await coursesOf(rows[0]!.id)).toEqual(['main', 'side']);
  });

  it.each<[string, string]>([
    ['a repeat', `'{main,main}'`],
    ['a null element', `'{main,NULL}'::public.recipe_course[]`],
    ['a two-dimensional array', `'{{main,side},{drink,component}}'`],
  ])('refuses %s', async (_name, value) => {
    const error = await errorOf(() =>
      db.query(`insert into public.recipes (title, courses) values ('Bad', ${value})`),
    );
    expect(error.code).toBe(CHECK_VIOLATION);
  });

  it('refuses a name that is not a course', async () => {
    const error = await errorOf(() =>
      db.query(`insert into public.recipes (title, courses) values ('Bad', '{starter}')`),
    );
    expect(error.code).toBe(INVALID_TEXT_REPRESENTATION);
  });

  it('limits execute on is_course_set to the signed-in role, as is_tag_set does', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role,
              has_function_privilege(r, 'public.is_course_set(public.recipe_course[])', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });

  it('keeps is_course_set immutable with a fixed search path', async () => {
    const { rows } = await db.query<{ provolatile: string; proconfig: string[] }>(
      `select provolatile, proconfig from pg_proc where proname = 'is_course_set'`,
    );
    expect(rows).toEqual([{ provolatile: 'i', proconfig: ['search_path=""'] }]);
  });
});

describe('the one-off tag rule on existing rows', () => {
  async function insertWithTags(title: string, tags: string[]): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.recipes (title, tags) values ($1, $2::text[]) returning id`,
      [title, tags],
    );
    return rows[0]!.id;
  }

  async function row(id: string): Promise<{ courses: string[]; tags: string[] }> {
    const { rows } = await db.query<{ courses: string[]; tags: string[] }>(
      'select courses::text[] as courses, tags from public.recipes where id = $1',
      [id],
    );
    return rows[0]!;
  }

  it.each<[string, string[], string[], string[]]>([
    ['no tags', [], [], []],
    ['no matching tag', ['soup', 'weeknight'], [], ['soup', 'weeknight']],
    ['one course and a cuisine', ['italian', 'dinner'], ['main'], ['italian']],
    ['a two-word synonym', ['main dish', 'soup'], ['main'], ['soup']],
    ['two courses, in enum order', ['pudding', 'dinner', 'x'], ['main', 'dessert'], ['x']],
    ['two words for one course', ['dinner', 'supper'], ['main'], []],
    ['keeps tag order', ['b', 'cake', 'a'], ['baking'], ['b', 'a']],
    [
      'only part of a tag is not enough',
      ['dinner party', 'cakewalk'],
      [],
      ['dinner party', 'cakewalk'],
    ],
  ])('with %s', async (_name, tags, courses, left) => {
    const id = await insertWithTags('Recipe', tags);
    await db.exec(dataStep());
    expect(await row(id)).toEqual({ courses, tags: left });
  });

  it('turns every synonym into its course', async () => {
    for (const course of RECIPE_COURSES) {
      const words = COURSE_SYNONYMS[course];
      // The tag limit is 20, so a course's words go in groups.
      for (let from = 0; from < words.length; from += 20) {
        await db.exec('truncate public.recipes cascade');
        const id = await insertWithTags('Recipe', words.slice(from, from + 20) as string[]);
        await db.exec(dataStep());
        expect(await row(id)).toEqual({ courses: [course], tags: [] });
      }
    }
  });

  it('leaves rows without a matching tag untouched, and does not repeat on a second run', async () => {
    const plain = await insertWithTags('Plain', ['soup']);
    const matched = await insertWithTags('Matched', ['dinner', 'soup']);
    const before = await db.query<{ updated_at: string }>(
      'select updated_at from public.recipes where id = $1',
      [plain],
    );
    await db.exec(dataStep());
    await db.exec(dataStep());
    expect(await row(matched)).toEqual({ courses: ['main'], tags: ['soup'] });
    const after = await db.query<{ updated_at: string }>(
      'select updated_at from public.recipes where id = $1',
      [plain],
    );
    expect(after.rows).toEqual(before.rows);
  });

  it('keeps the SQL synonym list the same as the one in @beryl/core', () => {
    const start = migrationSql.indexOf('with synonym (word, course) as');
    const values = migrationSql.slice(start, migrationSql.indexOf('found as (', start));
    const pairs = [...values.matchAll(/\('([a-z ]+)', '([a-z]+)'\)/g)].map(
      (match) => `${match[2]}:${match[1]}`,
    );
    const expected = RECIPE_COURSES.flatMap((course) =>
      COURSE_SYNONYMS[course].map((word) => `${course}:${word}`),
    );
    expect([...pairs].sort()).toEqual([...expected].sort());
  });
});

describe('save_recipe courses', () => {
  it.each(['admin', 'editor'] as const)('lets %s create a recipe with courses', async (name) => {
    const id = await save(actors[name], { title: 'Soup', courses: ['main', 'side'] });
    expect(await coursesOf(id)).toEqual(['main', 'side']);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ['no courses key', {}, []],
    ['null courses', { courses: null }, []],
    ['an empty list', { courses: [] }, []],
  ])('on create with %s stores %j', async (_name, extra, expected) => {
    const id = await save(actors.editor, { title: 'Soup', ...extra });
    expect(await coursesOf(id)).toEqual(expected);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ['no courses key keeps them', {}, ['main', 'side']],
    ['null courses keeps them', { courses: null }, ['main', 'side']],
    ['an empty list clears them', { courses: [] }, []],
    ['new courses replace them', { courses: ['dessert'] }, ['dessert']],
  ])('on update, %s', async (_name, extra, expected) => {
    const id = await save(actors.editor, { title: 'Soup', courses: ['main', 'side'] });
    await save(actors.editor, { id, title: 'Soup again', ...extra });
    expect(await coursesOf(id)).toEqual(expected);
  });

  it.each<[string, unknown, string]>([
    ['a repeat', ['main', 'main'], CHECK_VIOLATION],
    ['an unknown course', ['starter'], INVALID_TEXT_REPRESENTATION],
  ])('refuses %s', async (_name, courses, code) => {
    const error = await errorOf(() => save(actors.editor, { title: 'Soup', courses }));
    expect(error.code).toBe(code);
  });

  it('keeps every other field, and tags, when only courses change', async () => {
    const id = await save(actors.editor, {
      title: 'Soup',
      tags: ['soup'],
      servings: 4,
      notes: 'Keep',
      status: 'keep',
      steps: ['Stir'],
    });
    await save(actors.editor, {
      id,
      title: 'Soup',
      servings: 4,
      notes: 'Keep',
      courses: ['main'],
    });
    const { rows } = await db.query(
      'select tags, servings, notes, status, steps, courses::text[] as courses from public.recipes where id = $1',
      [id],
    );
    expect(rows).toEqual([
      {
        tags: ['soup'],
        servings: 4,
        notes: 'Keep',
        status: 'keep',
        steps: ['Stir'],
        courses: ['main'],
      },
    ]);
  });

  it('is refused for the groceries role, anon, and service_role', async () => {
    for (const actor of [actors.groceries, anon, service]) {
      const error = await errorOf(() => save(actor, { title: 'No', courses: ['main'] }));
      expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it('still runs as the caller, with the same grants as before', async () => {
    const { rows } = await db.query<{ secdef: boolean; role: string; allowed: boolean }>(
      `select p.prosecdef as secdef, r as role,
              has_function_privilege(r, p.oid, 'execute') as allowed
       from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) as r
       where p.oid = 'public.save_recipe(jsonb, jsonb)'::regprocedure order by r`,
    );
    expect(rows).toEqual([
      { secdef: false, role: 'anon', allowed: false },
      { secdef: false, role: 'authenticated', allowed: true },
      { secdef: false, role: 'service_role', allowed: false },
    ]);
  });
});

describe('recipe_list courses', () => {
  it('shows courses and keeps the grants', async () => {
    const id = await save(actors.editor, { title: 'Soup', courses: ['main', 'side'] });
    const { rows } = await queryAs<{ courses: string[] }>(
      db,
      actors.editor,
      'select courses::text[] as courses from public.recipe_list where id = $1',
      [id],
    );
    expect(rows).toEqual([{ courses: ['main', 'side'] }]);

    const filtered = await queryAs<{ id: string }>(
      db,
      actors.editor,
      `select id from public.recipe_list where courses @> array['side']::public.recipe_course[]`,
    );
    expect(filtered.rows).toEqual([{ id }]);

    // The groceries role may read the view, and row-level security hides every row.
    const hidden = await queryAs(db, actors.groceries, 'select courses from public.recipe_list');
    expect(hidden.rows).toEqual([]);
    for (const actor of [anon, service]) {
      const error = await errorOf(() =>
        queryAs(db, actor, 'select courses from public.recipe_list'),
      );
      expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it('is a security invoker view that only signed-in roles can read', async () => {
    const { rows } = await db.query<{ options: string[] | null; role: string; allowed: boolean }>(
      `select c.reloptions as options, r as role,
              has_table_privilege(r, c.oid, 'select') as allowed
       from pg_class c, unnest(array['anon', 'authenticated', 'service_role']) as r
       where c.oid = 'public.recipe_list'::regclass order by r`,
    );
    expect(rows.map((row) => [row.role, row.allowed])).toEqual([
      ['anon', false],
      ['authenticated', true],
      ['service_role', false],
    ]);
    expect(rows[0]!.options).toContain('security_invoker=true');
  });
});
