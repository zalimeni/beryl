import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_PARAMETER = '22023';
const INVALID_TEXT_REPRESENTATION = '22P02';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
  flagged: '10000000-0000-4000-8000-000000000001',
  clean: '10000000-0000-4000-8000-000000000002',
  empty: '10000000-0000-4000-8000-000000000003',
  missing: '10000000-0000-4000-8000-0000000000ff',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.groceries, ids.outsider]) {
    await createAuthUser(db, id);
  }
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes cascade');
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
  );
  await db.query(
    `insert into public.recipes (id, title) values ($1, 'Flagged'), ($2, 'Clean'), ($3, 'Empty')`,
    [ids.flagged, ids.clean, ids.empty],
  );
  await db.query(
    `insert into public.recipe_ingredients (recipe_id, position, original_text, needs_review)
     values ($1, 0, 'a line', false), ($1, 1, 'a flagged line', true), ($2, 0, 'a line', false)`,
    [ids.flagged, ids.clean],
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

/** Call set_recipes_status as an actor. Returns the number changed. */
async function setStatus(actor: Actor, recipeIds: unknown, status: string | null) {
  const { rows } = await queryAs<{ changed: number }>(
    db,
    actor,
    'select public.set_recipes_status($1::uuid[], $2::public.recipe_status) as changed',
    [recipeIds, status],
  );
  return rows[0]!.changed;
}

async function statuses() {
  const { rows } = await db.query<{ id: string; status: string; reviewed: boolean }>(
    `select id, status, reviewed_at is not null as reviewed from public.recipes order by id`,
  );
  return rows;
}

describe('recipe_list view', () => {
  it('marks recipes that have a flagged line', async () => {
    const { rows } = await queryAs<{ id: string; needs_review: boolean }>(
      db,
      actors.editor,
      'select id, needs_review from public.recipe_list order by id',
    );
    expect(rows).toEqual([
      { id: ids.flagged, needs_review: true },
      { id: ids.clean, needs_review: false },
      { id: ids.empty, needs_review: false },
    ]);
  });

  it.each([
    ['admin', 3],
    ['editor', 3],
    ['groceries', 0],
    ['outsider', 0],
  ] as const)('shows %s %i rows', async (name, expected) => {
    const { rows } = await queryAs(db, actors[name], 'select id from public.recipe_list');
    expect(rows).toHaveLength(expected);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('refuses %s', async (_name, actor) => {
    const error = await errorOf(() => queryAs(db, actor, 'select id from public.recipe_list'));
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('runs with the caller rights', async () => {
    const { rows } = await db.query<{ options: string[] | null }>(
      `select c.reloptions as options from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = 'recipe_list'`,
    );
    expect(rows[0]!.options).toContain('security_invoker=true');
  });

  it('hides flagged lines a role cannot read', async () => {
    // The groceries role reads no ingredient lines, so even a marker built
    // from a table it can read would show nothing. It reads no recipes either.
    const { rows } = await queryAs(
      db,
      actors.groceries,
      'select id from public.recipe_list where needs_review',
    );
    expect(rows).toEqual([]);
  });
});

describe('set_recipes_status()', () => {
  it.each(['admin', 'editor'] as const)('lets %s change many recipes at once', async (name) => {
    const changed = await setStatus(actors[name], [ids.flagged, ids.clean], 'keep');
    expect(changed).toBe(2);
    expect(await statuses()).toEqual([
      { id: ids.flagged, status: 'keep', reviewed: true },
      { id: ids.clean, status: 'keep', reviewed: true },
      { id: ids.empty, status: 'to_try', reviewed: false },
    ]);
  });

  it.each(['groceries', 'outsider'] as const)('changes nothing for %s', async (name) => {
    const changed = await setStatus(actors[name], [ids.flagged, ids.clean], 'keep');
    expect(changed).toBe(0);
    expect((await statuses()).every((row) => row.status === 'to_try' && !row.reviewed)).toBe(true);
  });

  it.each([
    ['anon', anon],
    ['service_role', service],
  ])('cannot be called by %s', async (_name, actor) => {
    const error = await errorOf(() => setStatus(actor, [ids.flagged], 'keep'));
    expect(error.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('skips ids that do not exist and counts a repeated id once', async () => {
    const changed = await setStatus(actors.editor, [ids.clean, ids.clean, ids.missing], 'retired');
    expect(changed).toBe(1);
  });

  it('allows 200 ids', async () => {
    const many = [ids.clean, ...Array.from({ length: 199 }, () => randomUUID())];
    expect(await setStatus(actors.editor, many, 'keep')).toBe(1);
  });

  it.each([
    ['a null list', null, 'keep', INVALID_PARAMETER],
    ['an empty list', [], 'keep', INVALID_PARAMETER],
    ['a null status', [ids.clean], null, INVALID_PARAMETER],
    ['a null id', [ids.clean, null], 'keep', INVALID_PARAMETER],
    ['a nested list', [[ids.clean], [ids.flagged]], 'keep', INVALID_PARAMETER],
    ['201 ids', Array.from({ length: 201 }, () => randomUUID()), 'keep', INVALID_PARAMETER],
    ['a malformed id', ['not-a-uuid'], 'keep', INVALID_TEXT_REPRESENTATION],
    ['an unknown status', [ids.clean], 'maybe', '22P02'],
  ])('refuses %s', async (_name, recipeIds, status, code) => {
    const error = await errorOf(() => setStatus(actors.admin, recipeIds, status));
    expect(error.code).toBe(code);
    expect((await statuses()).every((row) => row.status === 'to_try')).toBe(true);
  });

  it('grants execute to authenticated only', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role,
         has_function_privilege(r, 'public.set_recipes_status(uuid[], public.recipe_status)', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });
});
