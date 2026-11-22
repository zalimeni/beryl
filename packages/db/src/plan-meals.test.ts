import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for planning a meal as a main plus extras (issue #307): the cascade,
// the two shape rules, the same-day rule, and who can read and write. Recipe
// titles and dates are neutral test inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const GENERATED_COLUMN = '428C9';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};

const [recipeMain, recipeSide, recipeDessert, recipeOther] = [
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
] as const;
const main = '20000000-0000-4000-8000-000000000001';
const side = '20000000-0000-4000-8000-000000000002';
const otherMain = '20000000-0000-4000-8000-000000000003';
const sameDayMain = '20000000-0000-4000-8000-000000000004';

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

type Outcome =
  | { readonly status: 'ok'; readonly rows: number }
  | { readonly status: 'error'; readonly code: string };

function isDbError(error: unknown): error is { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}

async function attempt(actor: Actor, sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await queryAs(db, actor, sql, params);
    return { status: 'ok', rows: result.affectedRows || result.rows.length };
  } catch (error) {
    if (isDbError(error)) return { status: 'error', code: error.code };
    throw error;
  }
}

const ok = (rows: number) => ({ status: 'ok', rows });
const failed = (code: string) => ({ status: 'error', code });
const denied = failed(INSUFFICIENT_PRIVILEGE);

const insertExtra = (meal: string, recipe: string, day = '2026-11-17', slot = 'weeknight_meal') =>
  `insert into public.plan_entries (planned_on, slot, recipe_id, meal_id)
   values ('${day}', '${slot}', '${recipe}', '${meal}')`;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`truncate public.members, public.recipes cascade;`);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(
    `insert into public.recipes (id, title)
     values ($1, 'Main'), ($2, 'Side'), ($3, 'Dessert'), ($4, 'Other')`,
    [recipeMain, recipeSide, recipeDessert, recipeOther],
  );
  await db.query(
    `insert into public.plan_entries (id, planned_on, slot, recipe_id)
     values ($1, '2026-11-17', 'weeknight_meal', $2), ($3, '2026-11-18', 'weeknight_meal', $2)`,
    [main, recipeMain, otherMain],
  );
  await db.query(
    `insert into public.plan_entries (id, planned_on, slot, recipe_id, meal_id)
     values ($1, '2026-11-17', 'weeknight_meal', $2, $3)`,
    [side, recipeSide, main],
  );
});

afterAll(async () => {
  await db.close();
});

const count = async (where = 'true') =>
  (
    await db.query<{ n: number }>(
      `select count(*)::int as n from public.plan_entries where ${where}`,
    )
  ).rows[0]!.n;

describe('extras cascade', () => {
  it('deletes the extras with their main', async () => {
    await db.query(
      `insert into public.plan_entries (planned_on, slot, recipe_id, meal_id)
      values ('2026-11-17', 'weeknight_meal', $1, $2)`,
      [recipeDessert, main],
    );
    expect(await count(`meal_id = '${main}'`)).toBe(2);
    await db.query('delete from public.plan_entries where id = $1', [main]);
    expect(await count(`planned_on = '2026-11-17'`)).toBe(0);
    expect(await count()).toBe(1);
  });

  it('keeps the main when one extra is removed', async () => {
    await db.query('delete from public.plan_entries where id = $1', [side]);
    expect(await count(`id = '${main}'`)).toBe(1);
  });

  it('removes extras when the main recipe is deleted', async () => {
    await db.query('delete from public.recipes where id = $1', [recipeMain]);
    expect(await count(`planned_on = '2026-11-17'`)).toBe(0);
  });

  it('keeps the cooked record of an extra when its main is removed', async () => {
    await db.query(
      `insert into public.cooked_meals (cooked_on, recipe_id, plan_entry_id)
       values ('2026-11-17', $1, $2)`,
      [recipeSide, side],
    );
    await db.query('delete from public.plan_entries where id = $1', [main]);
    const { rows } = await db.query(`select plan_entry_id from public.cooked_meals`);
    expect(rows).toEqual([{ plan_entry_id: null }]);
  });
});

describe('the shape rules', () => {
  it('reads a main and an extra from meal_id', async () => {
    const { rows } = await db.query(
      `select id, is_extra from public.plan_entries where planned_on = '2026-11-17' order by is_extra`,
    );
    expect(rows).toEqual([
      { id: main, is_extra: false },
      { id: side, is_extra: true },
    ]);
  });

  it.each([
    ['an extra cannot have extras', insertExtra(side, recipeDessert), FOREIGN_KEY_VIOLATION],
    [
      'an extra cannot be its own meal',
      `update public.plan_entries set meal_id = id where id = '${otherMain}'`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'a main with extras cannot change only its slot',
      `update public.plan_entries set slot = 'leftovers' where id = '${main}'`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'an extra cannot move to another day alone',
      `update public.plan_entries set planned_on = '2026-11-20' where id = '${side}'`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'an extra cannot change only its slot',
      `update public.plan_entries set slot = 'leftovers' where id = '${side}'`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'an extra needs a main that exists',
      insertExtra('30000000-0000-4000-8000-000000000009', recipeDessert),
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'an extra shares its main day',
      insertExtra(main, recipeDessert, '2026-11-19'),
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'an extra shares its main slot',
      insertExtra(main, recipeDessert, '2026-11-17', 'leftovers'),
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'a main with extras stays on its day',
      `update public.plan_entries set planned_on = '2026-11-20' where id = '${main}'`,
      FOREIGN_KEY_VIOLATION,
    ],
    [
      'the same recipe cannot be added twice to a meal',
      insertExtra(main, recipeSide),
      UNIQUE_VIOLATION,
    ],
    [
      'is_extra cannot be written',
      `update public.plan_entries set is_extra = true where id = '${otherMain}'`,
      GENERATED_COLUMN,
    ],
  ])('%s', async (_name, sql, code) => {
    const error = await db.exec(sql).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isDbError(error) && error.code).toBe(code);
  });

  it('does not let a main with extras become an extra of a main on the same day and slot', async () => {
    // Only the extra rule can refuse this: the target is on the same day and slot.
    await db.query(
      `insert into public.plan_entries (id, planned_on, slot, recipe_id)
       values ($1, '2026-11-17', 'weeknight_meal', $2)`,
      [sameDayMain, recipeOther],
    );
    const error = await db
      .query(`update public.plan_entries set meal_id = $1 where id = $2`, [sameDayMain, main])
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(isDbError(error) && error.code).toBe(FOREIGN_KEY_VIOLATION);
  });

  it.each([
    ['an extra on its main day and slot', insertExtra(main, recipeDessert)],
    ['a second extra', insertExtra(main, recipeOther)],
  ])('allows %s', async (_name, sql) => {
    await db.exec(sql);
    expect(await count(`meal_id = '${main}'`)).toBeGreaterThanOrEqual(2);
  });

  it('keeps a main with a recipe that is also an extra elsewhere', async () => {
    await db.exec(insertExtra(otherMain, recipeSide, '2026-11-18'));
    expect(await count(`recipe_id = '${recipeSide}'`)).toBe(2);
  });
});

describe('plan_entries access with extras', () => {
  it.each([
    ['admin', ok(3)],
    ['editor', ok(3)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('select as %s', async (name, expected) => {
    expect(await attempt(actors[name], 'select * from public.plan_entries')).toEqual(expected);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['outsider', denied],
    ['anon', denied],
  ] as const)('add an extra as %s', async (name, expected) => {
    expect(await attempt(actors[name], insertExtra(main, recipeDessert))).toEqual(expected);
  });

  it.each([
    ['admin', ok(1), 1],
    ['editor', ok(1), 1],
    ['outsider', ok(0), 3],
    ['anon', denied, 3],
  ] as const)('delete a main as %s', async (name, expected, left) => {
    // The affected-row count holds the main only. The cascade removes its
    // extra inside the same statement, so the actor needs no right on it.
    expect(
      await attempt(actors[name], 'delete from public.plan_entries where id = $1', [main]),
    ).toEqual(expected);
    expect(await count()).toBe(left);
  });

  it('does not let a person move an extra to another meal', async () => {
    expect(
      await attempt(actors.editor, 'update public.plan_entries set meal_id = $1 where id = $2', [
        otherMain,
        side,
      ]),
    ).toEqual(denied);
  });

  it('denies the server key', async () => {
    expect(await attempt(service, insertExtra(main, recipeDessert))).toEqual(denied);
  });
});

describe('column grants on plan_entries', () => {
  const privilege = async (column: string, kind: 'insert' | 'update') =>
    (
      await db.query<{ ok: boolean }>(
        `select has_column_privilege('authenticated', 'public.plan_entries', $1, $2) as ok`,
        [column, kind.toUpperCase()],
      )
    ).rows[0]!.ok;

  it.each([
    ['meal_id', 'insert', true],
    ['meal_id', 'update', false],
    ['recipe_id', 'update', true],
    ['planned_on', 'update', true],
    ['is_extra', 'insert', false],
    ['is_extra', 'update', false],
    ['main_is_extra', 'insert', false],
    ['main_is_extra', 'update', false],
  ] as const)('%s %s is %s for authenticated', async (column, kind, expected) => {
    expect(await privilege(column, kind)).toBe(expected);
  });

  it.each([
    [
      'is_extra',
      `insert into public.plan_entries (planned_on, recipe_id, is_extra) values ('2026-11-21', '${recipeOther}', true)`,
    ],
    [
      'main_is_extra',
      `insert into public.plan_entries (planned_on, recipe_id, main_is_extra) values ('2026-11-21', '${recipeOther}', false)`,
    ],
  ])('refuses a write to %s even as editor', async (_name, sql) => {
    expect(await attempt(actors.editor, sql)).toEqual(failed(GENERATED_COLUMN));
  });
});
