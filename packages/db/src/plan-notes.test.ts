import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for plan entries with a note instead of a recipe, and the frozen
// kind (issue #351): the one-of check, the extras rule, the keys, the grants,
// and who can read and write. Titles, notes, and dates are neutral inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';
const GENERATED_COLUMN = '428C9';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const recipe = '10000000-0000-4000-8000-000000000001';
const side = '10000000-0000-4000-8000-000000000002';
const noteMain = '20000000-0000-4000-8000-000000000001';
const recipeMain = '20000000-0000-4000-8000-000000000002';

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

const insertNote = (note: string, day = '2026-11-20', slot = 'weeknight_meal') =>
  `insert into public.plan_entries (planned_on, slot, note) values ('${day}', '${slot}', '${note}')`;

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
  await db.query(`insert into public.recipes (id, title) values ($1, 'Main'), ($2, 'Side')`, [
    recipe,
    side,
  ]);
  await db.query(
    `insert into public.plan_entries (id, planned_on, slot, note)
     values ($1, '2026-11-20', 'weeknight_meal', 'Order in pizza')`,
    [noteMain],
  );
  await db.query(
    `insert into public.plan_entries (id, planned_on, slot, recipe_id)
     values ($1, '2026-11-21', 'weeknight_meal', $2)`,
    [recipeMain, recipe],
  );
});

afterAll(async () => {
  await db.close();
});

const run = async (sql: string): Promise<string | null> => {
  const error = await db.exec(sql).then(
    () => null,
    (e: unknown) => e,
  );
  return isDbError(error) ? error.code : null;
};

describe('exactly one of recipe or note', () => {
  it.each([
    [
      'both',
      `insert into public.plan_entries (planned_on, recipe_id, note) values ('2026-11-22', '${recipe}', 'x')`,
    ],
    ['neither', `insert into public.plan_entries (planned_on) values ('2026-11-22')`],
    ['an empty note', insertNote('')],
    ['a blank note', insertNote('   ')],
    ['a note of 121 characters', insertNote('a'.repeat(121))],
    [
      'a recipe entry given a note',
      `update public.plan_entries set note = 'x' where id = '${recipeMain}'`,
    ],
    [
      'a note entry given a recipe',
      `update public.plan_entries set recipe_id = '${recipe}' where id = '${noteMain}'`,
    ],
    [
      'a note entry with its note cleared',
      `update public.plan_entries set note = null where id = '${noteMain}'`,
    ],
  ])('refuses %s', async (_name, sql) => {
    expect(await run(sql)).toBe(CHECK_VIOLATION);
  });

  it.each([
    ['a note of 1 character', insertNote('a', '2026-11-22')],
    ['a note of 120 characters', insertNote('a'.repeat(120), '2026-11-22')],
    [
      'a note with markup, kept as text',
      insertNote('<b>Dinner at Allison&#39;s</b>', '2026-11-22'),
    ],
    ['a note on a frozen entry', insertNote('Freezer lasagne', '2026-11-22', 'frozen')],
    ['a note on a leftovers entry', insertNote('Takeaway curry', '2026-11-22', 'leftovers')],
    [
      'a frozen recipe',
      `insert into public.plan_entries (planned_on, slot, recipe_id) values ('2026-11-22', 'frozen', '${recipe}')`,
    ],
  ])('allows %s', async (_name, sql) => {
    expect(await run(sql)).toBeNull();
  });

  it('swaps a note for a recipe in one update', async () => {
    await db.exec(
      `update public.plan_entries set recipe_id = '${recipe}', note = null where id = '${noteMain}'`,
    );
    const { rows } = await db.query(
      `select recipe_id, note from public.plan_entries where id = $1`,
      [noteMain],
    );
    expect(rows).toEqual([{ recipe_id: recipe, note: null }]);
  });

  it('keeps the note text as given', async () => {
    const { rows } = await db.query(`select note from public.plan_entries where id = $1`, [
      noteMain,
    ]);
    expect(rows).toEqual([{ note: 'Order in pizza' }]);
  });
});

describe('extras only on recipe mains', () => {
  const extra = (meal: string, day: string) =>
    `insert into public.plan_entries (planned_on, slot, recipe_id, meal_id)
     values ('${day}', 'weeknight_meal', '${side}', '${meal}')`;

  it.each([
    ['an extra on a note main', extra(noteMain, '2026-11-20'), FOREIGN_KEY_VIOLATION],
    [
      'a note as an extra',
      `insert into public.plan_entries (planned_on, slot, note, meal_id)
       values ('2026-11-21', 'weeknight_meal', 'Side of chips', '${recipeMain}')`,
      CHECK_VIOLATION,
    ],
  ])('refuses %s', async (_name, sql, code) => {
    expect(await run(sql)).toBe(code);
  });

  const toNote = `update public.plan_entries set recipe_id = null, note = 'x' where id = '${recipeMain}'`;

  it('refuses a recipe main with extras becoming a note', async () => {
    await db.exec(extra(recipeMain, '2026-11-21'));
    expect(await run(toNote)).toBe(FOREIGN_KEY_VIOLATION);
  });

  it('allows a recipe main with no extras to become a note', async () => {
    expect(await run(toNote)).toBeNull();
    const { rows } = await db.query(
      `select recipe_id, note from public.plan_entries where id = $1`,
      [recipeMain],
    );
    expect(rows).toEqual([{ recipe_id: null, note: 'x' }]);
  });

  it('still allows an extra on a recipe main', async () => {
    expect(await run(extra(recipeMain, '2026-11-21'))).toBeNull();
  });

  it('removes nothing else when a note entry is deleted', async () => {
    await db.exec(`delete from public.plan_entries where id = '${noteMain}'`);
    const { rows } = await db.query(`select count(*)::int as n from public.plan_entries`);
    expect(rows).toEqual([{ n: 1 }]);
  });
});

describe('keys', () => {
  it.each([
    ['the same note on the same day and kind', insertNote('Order in pizza'), UNIQUE_VIOLATION],
    ['the same note on another day', insertNote('Order in pizza', '2026-11-22'), null],
    ['the same note in another kind', insertNote('Order in pizza', '2026-11-20', 'frozen'), null],
    ['a different note on the same day', insertNote('Day off'), null],
  ])('%s', async (_name, sql, code) => {
    expect(await run(sql)).toBe(code);
  });

  it('allows several entries without a recipe on a day, since a null recipe never clashes', async () => {
    await db.exec(insertNote('Day off', '2026-11-22'));
    await db.exec(insertNote('Dinner out', '2026-11-22'));
    const { rows } = await db.query(
      `select count(*)::int as n from public.plan_entries where planned_on = '2026-11-22'`,
    );
    expect(rows).toEqual([{ n: 2 }]);
  });

  it('still refuses the same recipe twice in a kind on a day', async () => {
    expect(
      await run(
        `insert into public.plan_entries (planned_on, slot, recipe_id) values ('2026-11-21', 'weeknight_meal', '${recipe}')`,
      ),
    ).toBe(UNIQUE_VIOLATION);
  });
});

describe('the frozen kind', () => {
  it('is the fourth value of plan_slot, after the three before it', async () => {
    const { rows } = await db.query<{ enumlabel: string }>(
      `select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
       where t.typname = 'plan_slot' order by e.enumsortorder`,
    );
    expect(rows.map((r) => r.enumlabel)).toEqual([
      'prep_session',
      'weeknight_meal',
      'leftovers',
      'frozen',
    ]);
  });

  it('does not mix kinds in the extras key: an extra on a frozen main shares its kind', async () => {
    await db.query(
      `insert into public.plan_entries (id, planned_on, slot, recipe_id)
       values ('20000000-0000-4000-8000-000000000009', '2026-11-23', 'frozen', $1)`,
      [recipe],
    );
    expect(
      await run(
        `insert into public.plan_entries (planned_on, slot, recipe_id, meal_id)
         values ('2026-11-23', 'frozen', '${side}', '20000000-0000-4000-8000-000000000009')`,
      ),
    ).toBeNull();
  });
});

describe('plan_entries access with notes', () => {
  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['outsider', denied],
    ['anon', denied],
  ] as const)('add a note as %s', async (name, expected) => {
    expect(await attempt(actors[name], insertNote('Day off', '2026-11-22'))).toEqual(expected);
  });

  it.each([
    ['admin', ok(2)],
    ['editor', ok(2)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('read notes as %s', async (name, expected) => {
    expect(await attempt(actors[name], 'select id, note from public.plan_entries')).toEqual(
      expected,
    );
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as const)('remove a note as %s', async (name, expected) => {
    expect(
      await attempt(actors[name], 'delete from public.plan_entries where id = $1', [noteMain]),
    ).toEqual(expected);
  });

  it('denies the server key', async () => {
    expect(await attempt(service, insertNote('Day off', '2026-11-22'))).toEqual(denied);
  });
});

describe('column grants for the note', () => {
  const privilege = async (column: string, kind: 'insert' | 'update') =>
    (
      await db.query<{ ok: boolean }>(
        `select has_column_privilege('authenticated', 'public.plan_entries', $1, $2) as ok`,
        [column, kind.toUpperCase()],
      )
    ).rows[0]!.ok;

  it.each([
    ['note', 'insert', true],
    ['note', 'update', true],
    ['is_note', 'insert', false],
    ['is_note', 'update', false],
    ['main_is_note', 'insert', false],
    ['main_is_note', 'update', false],
  ] as const)('%s %s is %s for authenticated', async (column, kind, expected) => {
    expect(await privilege(column, kind)).toBe(expected);
  });

  it('gives anon nothing on the note', async () => {
    const { rows } = await db.query<{ ok: boolean }>(
      `select has_column_privilege('anon', 'public.plan_entries', 'note', 'SELECT') as ok`,
    );
    expect(rows[0]!.ok).toBe(false);
  });

  it('refuses a write to is_note even as editor', async () => {
    expect(
      await attempt(
        actors.editor,
        `insert into public.plan_entries (planned_on, note, is_note) values ('2026-11-22', 'x', true)`,
      ),
    ).toEqual(failed(GENERATED_COLUMN));
  });
});
