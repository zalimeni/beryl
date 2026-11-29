import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261126170000_leftovers_prompt.sql (issue #372): the household
// setting and the one flag on a cooked meal. Neutral test inputs only.

const INSUFFICIENT_PRIVILEGE = '42501';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const recipe = '10000000-0000-4000-8000-00000000000a';
const cooked = '30000000-0000-4000-8000-000000000001';

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
  anon,
  service,
} satisfies Record<string, Actor>;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`truncate public.members, public.recipes cascade`);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(`insert into public.recipes (id, title) values ($1, 'First')`, [recipe]);
  await db.query(
    `insert into public.cooked_meals (id, cooked_on, recipe_id) values ($1, '2026-11-16', $2)`,
    [cooked, recipe],
  );
  await db.exec(`update public.household_settings set ask_leftovers = false`);
});

afterAll(async () => {
  await db.close();
});

async function run(actor: Actor, sql: string): Promise<'ok' | string> {
  try {
    const result = await queryAs(db, actor, sql);
    return result.affectedRows === 0 ? 'no rows' : 'ok';
  } catch (error) {
    return (error as { code: string }).code;
  }
}

describe('household_settings.ask_leftovers', () => {
  it('is off by default', async () => {
    const { rows } = await db.query(`select ask_leftovers from public.household_settings`);
    expect(rows).toEqual([{ ask_leftovers: false }]);
  });

  it.each([
    ['admin', 'ok'],
    ['editor', 'ok'],
    ['outsider', 'no rows'],
    ['anon', INSUFFICIENT_PRIVILEGE],
    ['service', INSUFFICIENT_PRIVILEGE],
  ] as const)('%s turning it on: %s', async (name, expected) => {
    expect(
      await run(actors[name], `update public.household_settings set ask_leftovers = true`),
    ).toBe(expected);
  });

  it('refuses null', async () => {
    expect(
      await run(actors.admin, `update public.household_settings set ask_leftovers = null`),
    ).toBe('23502');
  });
});

describe('cooked_meals.leftovers_frozen', () => {
  const freeze = `update public.cooked_meals set leftovers_frozen = true`;

  it('is false by default', async () => {
    const { rows } = await db.query(`select leftovers_frozen from public.cooked_meals`);
    expect(rows).toEqual([{ leftovers_frozen: false }]);
  });

  it.each([
    ['admin', 'ok'],
    ['editor', 'ok'],
    ['outsider', 'no rows'],
    ['anon', INSUFFICIENT_PRIVILEGE],
    ['service', INSUFFICIENT_PRIVILEGE],
  ] as const)('%s freezing: %s', async (name, expected) => {
    expect(await run(actors[name], freeze)).toBe(expected);
  });

  it.each([
    ['the day', `update public.cooked_meals set cooked_on = '2026-11-15'`],
    ['the recipe', `update public.cooked_meals set recipe_id = recipe_id`],
    ['the plan link', `update public.cooked_meals set plan_entry_id = null`],
  ])('does not let an editor change %s', async (_name, sql) => {
    expect(await run(actors.editor, sql)).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('is not writable on insert', async () => {
    expect(
      await run(
        actors.editor,
        `insert into public.cooked_meals (recipe_id, leftovers_frozen) values ('${recipe}', true)`,
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
