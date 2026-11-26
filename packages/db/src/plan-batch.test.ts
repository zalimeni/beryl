import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, user, type Actor } from './rls';

// Tests for the batch on a planned meal (issue #381): the stored value, the
// allowed values, the kinds that cannot have one, and the column grants.
// Titles and dates are neutral inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const recipe = '10000000-0000-4000-8000-000000000001';
const entry = '20000000-0000-4000-8000-000000000001';

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

function isDbError(error: unknown): error is { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}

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
  await db.query(`insert into public.recipes (id, title) values ($1, 'Main')`, [recipe]);
  await db.query(
    `insert into public.plan_entries (id, planned_on, slot, recipe_id)
     values ($1, '2026-11-21', 'weeknight_meal', $2)`,
    [entry, recipe],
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

const batchOf = async (id: string): Promise<string> => {
  const { rows } = await db.query<{ batch: string }>(
    `select batch::text as batch from public.plan_entries where id = $1`,
    [id],
  );
  return rows[0]!.batch;
};

describe('batch on a planned meal', () => {
  it('is 1 when not given', async () => {
    expect(await batchOf(entry)).toBe('1');
  });

  it.each(['0.5', '1', '2', '3', '4'])('saves and reads %s', async (batch) => {
    await db.exec(`update public.plan_entries set batch = ${batch} where id = '${entry}'`);
    expect(Number(await batchOf(entry))).toBe(Number(batch));
  });

  it('saves a batch given on insert', async () => {
    await db.exec(
      `insert into public.plan_entries (planned_on, slot, recipe_id, batch)
       values ('2026-11-22', 'prep_session', '${recipe}', 3)`,
    );
    const { rows } = await db.query<{ batch: string }>(
      `select batch::text as batch from public.plan_entries where planned_on = '2026-11-22'`,
    );
    expect(Number(rows[0]!.batch)).toBe(3);
  });

  it.each(['0', '-1', '1.5', '5', '0.25', '10'])('refuses a batch of %s', async (batch) => {
    expect(await run(`update public.plan_entries set batch = ${batch} where id = '${entry}'`)).toBe(
      CHECK_VIOLATION,
    );
  });

  it('refuses a null batch', async () => {
    expect(await run(`update public.plan_entries set batch = null where id = '${entry}'`)).toBe(
      '23502',
    );
  });

  it.each(['leftovers', 'frozen'])('refuses a batch of 2 on a %s entry', async (slot) => {
    expect(
      await run(
        `insert into public.plan_entries (planned_on, slot, recipe_id, batch)
         values ('2026-11-22', '${slot}', '${recipe}', 2)`,
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it.each(['leftovers', 'frozen'])('allows a batch of 1 on a %s entry', async (slot) => {
    expect(
      await run(
        `insert into public.plan_entries (planned_on, slot, recipe_id)
         values ('2026-11-22', '${slot}', '${recipe}')`,
      ),
    ).toBeNull();
  });

  it('refuses a batch of 2 on a note', async () => {
    expect(
      await run(
        `insert into public.plan_entries (planned_on, slot, note, batch)
         values ('2026-11-22', 'weeknight_meal', 'Day off', 2)`,
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it('keeps the batch when the recipe is swapped', async () => {
    await db.exec(`update public.plan_entries set batch = 2 where id = '${entry}'`);
    await db.query(`insert into public.recipes (id, title) values ($1, 'Other')`, [
      '10000000-0000-4000-8000-000000000002',
    ]);
    await db.exec(
      `update public.plan_entries set recipe_id = '10000000-0000-4000-8000-000000000002'
       where id = '${entry}'`,
    );
    expect(Number(await batchOf(entry))).toBe(2);
  });
});

describe('who can set the batch', () => {
  const setBatch = async (actor: Actor) => {
    try {
      const result = await queryAs(
        db,
        actor,
        `update public.plan_entries set batch = 2 where id = '${entry}'`,
      );
      return { status: 'ok', rows: result.affectedRows ?? 0 };
    } catch (error) {
      if (isDbError(error)) return { status: 'error', code: error.code };
      throw error;
    }
  };

  it.each([
    ['admin', { status: 'ok', rows: 1 }],
    ['editor', { status: 'ok', rows: 1 }],
    ['outsider', { status: 'ok', rows: 0 }],
    ['anon', { status: 'error', code: INSUFFICIENT_PRIVILEGE }],
  ] as const)('update as %s', async (name, expected) => {
    expect(await setBatch(actors[name])).toEqual(expected);
  });
});

describe('column grants for the batch', () => {
  const privilege = async (role: string, kind: string) =>
    (
      await db.query<{ ok: boolean }>(
        `select has_column_privilege($1, 'public.plan_entries', 'batch', $2) as ok`,
        [role, kind],
      )
    ).rows[0]!.ok;

  it.each([
    ['authenticated', 'INSERT', true],
    ['authenticated', 'UPDATE', true],
    ['authenticated', 'SELECT', true],
    ['anon', 'INSERT', false],
    ['anon', 'UPDATE', false],
    ['anon', 'SELECT', false],
  ] as const)('%s %s is %s', async (role, kind, expected) => {
    expect(await privilege(role, kind)).toBe(expected);
  });

  it('has no function that reads or writes the batch of a plan entry', async () => {
    const { rows } = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
       where s.nspname = 'public' and p.prosrc ilike '%plan_entries%'
         and p.prosrc ~* '\\mbatch\\M' order by 1`,
    );
    expect(rows).toEqual([]);
  });

  it('has no function that inserts or updates plan entries, so none sets a batch', async () => {
    const { rows } = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
       where s.nspname = 'public'
         and p.prosrc ~* '(insert\\s+into|update)\\s+(public\\.)?plan_entries'
       order by 1`,
    );
    expect(rows).toEqual([]);
  });
});
