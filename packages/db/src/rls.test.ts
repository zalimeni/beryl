import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, asActor, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const RAISE_EXCEPTION = 'P0001';
const CHECK_VIOLATION = '23514';
const LAST_ADMIN = 'cannot remove or demote the last admin';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  editor2: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
  guest: '00000000-0000-4000-8000-0000000000a0',
  spare: '00000000-0000-4000-8000-000000000005',
  recipe: '10000000-0000-4000-8000-000000000001',
  canonical: '20000000-0000-4000-8000-000000000001',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  editor2: user(ids.editor2),
  outsider: user(ids.outsider),
  // An anonymous sign-in gets the `authenticated` role in Supabase.
  guest: user(ids.guest, { isAnonymous: true }),
  anon,
} satisfies Record<string, Actor>;

type ActorName = keyof typeof actors;

type Outcome =
  | { readonly status: 'ok'; readonly rows: number }
  | { readonly status: 'error'; readonly code: string; readonly message: string };

function isDbError(error: unknown): error is { code: string; message: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}

/** Run a statement as an actor and capture success or failure. */
async function attempt(
  actor: Actor,
  sql: string,
  params: unknown[] = [],
  measure: 'affected' | 'count' = 'affected',
): Promise<Outcome> {
  try {
    const result = await queryAs<{ n: number }>(db, actor, sql, params);
    const rows = measure === 'count' ? result.rows[0]!.n : (result.affectedRows ?? 0);
    return { status: 'ok', rows };
  } catch (error) {
    if (isDbError(error)) {
      return { status: 'error', code: error.code, message: error.message };
    }
    throw error;
  }
}

const ok = (rows: number) => ({ status: 'ok', rows });
const denied = { status: 'error', code: INSUFFICIENT_PRIVILEGE };

let db: PGlite;

// Booting PGlite and applying migrations takes a couple of seconds, so build
// one database per file and reset the rows between tests.
beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids).slice(0, 6)) await createAuthUser(db, id);
}, 60_000);

// Runs as the owner (postgres), which bypasses RLS. Truncate skips the
// last-admin trigger, which is what a reset needs.
beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.canonical_ingredients cascade');
  await db.query(
    `insert into public.members (user_id, role) values
       ($1, 'admin'), ($2, 'editor'), ($3, 'editor')`,
    [ids.admin, ids.editor, ids.editor2],
  );
  await db.query(`insert into public.recipes (id, title) values ($1, 'Fixture recipe')`, [
    ids.recipe,
  ]);
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'fixture')`, [
    ids.canonical,
  ]);
  await db.query(
    `insert into public.ingredient_aliases (canonical_ingredient_id, alias)
     values ($1, 'fixture alias')`,
    [ids.canonical],
  );
  await db.query(
    `insert into public.recipe_ingredients (recipe_id, position, original_text)
     values ($1, 0, '1 fixture')`,
    [ids.recipe],
  );
});

afterAll(async () => {
  await db.close();
});

// ---------------------------------------------------------------------
// Recipe data tables
// ---------------------------------------------------------------------

const contentTables = {
  recipes: {
    insert: [`insert into public.recipes (title) values ('New recipe')`, []],
    update: `update public.recipes set notes = 'changed'`,
  },
  recipe_ingredients: {
    insert: [
      `insert into public.recipe_ingredients (recipe_id, position, original_text)
       values ($1, 1, '2 new')`,
      [ids.recipe],
    ],
    update: `update public.recipe_ingredients set note = 'changed'`,
  },
  canonical_ingredients: {
    insert: [`insert into public.canonical_ingredients (name) values ('new thing')`, []],
    update: `update public.canonical_ingredients set nutrient_ref = 'changed'`,
  },
  ingredient_aliases: {
    insert: [
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias)
       values ($1, 'new alias')`,
      [ids.canonical],
    ],
    update: `update public.ingredient_aliases set alias = alias || ' changed'`,
  },
} as const;

type Expectation = 'full' | 'blocked' | 'denied';

// Catalog entries are deleted only by `delete_unused_catalog_entry` and
// `undo_import_run` (#416), so no signed-in role holds table-level delete.
const noDirectDelete: readonly string[] = ['canonical_ingredients'];

// full: every operation works. blocked: reads see nothing, writes change
// nothing or fail RLS. denied: no table privilege at all.
const contentAccess: Record<ActorName, Expectation> = {
  admin: 'full',
  editor: 'full',
  editor2: 'full',
  outsider: 'blocked',
  guest: 'blocked',
  anon: 'denied',
};

const contentCases = Object.keys(contentTables).flatMap((table) =>
  (Object.keys(contentAccess) as ActorName[]).map((name) => ({
    table: table as keyof typeof contentTables,
    name,
    access: contentAccess[name],
  })),
);

describe('recipe data policies', () => {
  it.each(contentCases)('$table: $name has $access access', async ({ table, name, access }) => {
    const actor = actors[name];
    const spec = contentTables[table];
    const [insertSql, insertParams] = spec.insert;

    const select = await attempt(
      actor,
      `select count(*)::int as n from public.${table}`,
      [],
      'count',
    );
    const insert = await attempt(actor, insertSql, [...insertParams]);
    const update = await attempt(actor, spec.update);
    const remove = await attempt(actor, `delete from public.${table}`);

    if (access === 'full') {
      expect(select).toEqual(ok(1));
      expect(insert).toEqual(ok(1));
      expect(update).toEqual(ok(2));
      if (noDirectDelete.includes(table)) expect(remove).toMatchObject(denied);
      else expect(remove).toEqual(ok(2));
    } else if (access === 'blocked') {
      expect(select).toEqual(ok(0));
      expect(insert).toMatchObject(denied);
      expect(update).toEqual(ok(0));
      if (noDirectDelete.includes(table)) expect(remove).toMatchObject(denied);
      else expect(remove).toEqual(ok(0));
    } else {
      expect(select).toMatchObject(denied);
      expect(insert).toMatchObject(denied);
      expect(update).toMatchObject(denied);
      expect(remove).toMatchObject(denied);
    }
  });

  it.each(['admin', 'editor', 'editor2'] as const)(
    'refuse a direct delete of a catalog entry for %s',
    async (name) => {
      expect(
        await attempt(actors[name], 'delete from public.canonical_ingredients where id = $1', [
          ids.canonical,
        ]),
      ).toMatchObject(denied);
      expect(
        await attempt(
          actors[name],
          'select count(*)::int as n from public.canonical_ingredients',
          [],
          'count',
        ),
      ).toEqual(ok(1));
    },
  );

  it('leave rows untouched after blocked writes', async () => {
    for (const name of ['outsider', 'guest', 'anon'] as const) {
      for (const table of Object.keys(contentTables)) {
        await attempt(actors[name], `delete from public.${table}`);
      }
    }
    const { rows } = await db.query<{ n: number }>(
      `select (select count(*) from public.recipes)
            + (select count(*) from public.recipe_ingredients)
            + (select count(*) from public.canonical_ingredients)
            + (select count(*) from public.ingredient_aliases) as n`,
    );
    expect(Number(rows[0]!.n)).toBe(4);
  });

  it.each(Object.keys(contentTables))('deny truncate on %s to signed-in users', async (table) => {
    expect(await attempt(actors.admin, `truncate public.${table} cascade`)).toMatchObject(denied);
  });

  it.each([...Object.keys(contentTables), 'members'])(
    'deny truncate on %s to service_role',
    async (table) => {
      expect(await attempt(service, `truncate public.${table} cascade`)).toMatchObject(denied);
    },
  );

  it('take effect at once when a member is removed', async () => {
    const select = 'select count(*)::int as n from public.recipes';
    expect(await attempt(actors.editor2, select, [], 'count')).toEqual(ok(1));
    await db.query('delete from public.members where user_id = $1', [ids.editor2]);
    expect(await attempt(actors.editor2, select, [], 'count')).toEqual(ok(0));
    await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [
      ids.editor2,
    ]);
  });
});

// ---------------------------------------------------------------------
// members
// ---------------------------------------------------------------------

describe('members policies', () => {
  it.each([
    ['admin', 3],
    ['editor', 1],
    ['editor2', 1],
    ['outsider', 0],
    ['guest', 0],
  ] as const)('let %s see %i row(s)', async (name, expected) => {
    expect(
      await attempt(actors[name], 'select count(*)::int as n from public.members', [], 'count'),
    ).toEqual(ok(expected));
  });

  it.each(['editor', 'editor2'] as const)('show %s only their own row', async (name) => {
    const { rows } = await queryAs<{ user_id: string }>(
      db,
      actors[name],
      'select user_id from public.members',
    );
    expect(rows).toEqual([{ user_id: ids[name] }]);
  });

  it.each(['admin', 'editor', 'editor2', 'outsider', 'guest'] as const)(
    'deny truncate on members to %s',
    async (name) => {
      expect(await attempt(actors[name], 'truncate public.members cascade')).toMatchObject(denied);
    },
  );

  it('deny anon any access', async () => {
    expect(await attempt(anon, 'select count(*)::int as n from public.members')).toMatchObject(
      denied,
    );
    expect(
      await attempt(anon, `insert into public.members (user_id, role) values ($1, 'admin')`, [
        ids.outsider,
      ]),
    ).toMatchObject(denied);
    expect(await attempt(anon, `update public.members set role = 'admin'`)).toMatchObject(denied);
    expect(await attempt(anon, 'delete from public.members')).toMatchObject(denied);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', denied],
    ['editor2', denied],
    ['outsider', denied],
    ['guest', denied],
  ] as const)('let only admin add a member (%s)', async (name, expected) => {
    const result = await attempt(
      actors[name],
      `insert into public.members (user_id, role, display_name) values ($1, 'editor', 'New')`,
      [ids.outsider],
    );
    expect(result).toMatchObject(expected);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(0)],
    ['editor2', ok(0)],
    ['outsider', ok(0)],
    ['guest', ok(0)],
  ] as const)("let only admin change another member's role (%s)", async (name, expected) => {
    const result = await attempt(
      actors[name],
      `update public.members set role = 'admin' where user_id = $1`,
      [ids.editor2],
    );
    expect(result).toEqual(expected);
  });

  it.each([
    ['admin', ok(1)],
    ['editor', ok(0)],
    ['editor2', ok(0)],
    ['outsider', ok(0)],
    ['guest', ok(0)],
  ] as const)('let only admin remove a member (%s)', async (name, expected) => {
    const result = await attempt(actors[name], 'delete from public.members where user_id = $1', [
      ids.editor2,
    ]);
    expect(result).toEqual(expected);
  });

  it.each(['editor', 'editor2'] as const)('stop %s promoting themselves', async (name) => {
    const result = await attempt(
      actors[name],
      `update public.members set role = 'admin' where user_id = $1`,
      [ids[name]],
    );
    expect(result).toEqual(ok(0));
    const { rows } = await db.query<{ role: string }>(
      'select role from public.members where user_id = $1',
      [ids[name]],
    );
    expect(rows[0]!.role).toBe('editor');
  });

  it.each(['editor', 'editor2'] as const)(
    'stop %s editing their own display name',
    async (name) => {
      const result = await attempt(
        actors[name],
        `update public.members set display_name = 'Changed' where user_id = $1`,
        [ids[name]],
      );
      expect(result).toEqual(ok(0));
    },
  );

  it.each(['outsider', 'guest'] as const)('stop %s adding themselves', async (name) => {
    const result = await attempt(
      actors[name],
      `insert into public.members (user_id, role) values ($1, 'admin')`,
      [ids[name]],
    );
    expect(result).toMatchObject(denied);
  });

  it('stop admin moving a row to another user', async () => {
    const result = await attempt(
      actors.admin,
      'update public.members set user_id = $1 where user_id = $2',
      [ids.outsider, ids.editor],
    );
    expect(result).toMatchObject(denied);
  });

  it('stop admin forging timestamps', async () => {
    const insert = await attempt(
      actors.admin,
      `insert into public.members (user_id, role, created_at) values ($1, 'editor', now())`,
      [ids.outsider],
    );
    const update = await attempt(actors.admin, 'update public.members set updated_at = now()');
    expect(insert).toMatchObject(denied);
    expect(update).toMatchObject(denied);
  });

  it('reject a user id that is not an auth user', async () => {
    const result = await attempt(
      actors.admin,
      `insert into public.members (user_id, role) values (gen_random_uuid(), 'editor')`,
    );
    expect(result).toMatchObject({ status: 'error', code: '23503' });
  });

  it.each(['', '   ', 'x'.repeat(81)])('reject display name %j', async (name) => {
    const result = await attempt(
      actors.admin,
      'update public.members set display_name = $1 where user_id = $2',
      [name, ids.editor],
    );
    expect(result).toMatchObject({ status: 'error', code: CHECK_VIOLATION });
  });

  it('delete the member row when the auth user is deleted', async () => {
    await db.query('delete from auth.users where id = $1', [ids.editor2]);
    const { rows } = await db.query('select 1 from public.members where user_id = $1', [
      ids.editor2,
    ]);
    expect(rows).toHaveLength(0);
    await createAuthUser(db, ids.editor2);
  });
});

// ---------------------------------------------------------------------
// current_member_role()
// ---------------------------------------------------------------------

describe('current_member_role()', () => {
  it.each([
    ['admin', 'admin'],
    ['editor', 'editor'],
    ['editor2', 'editor'],
    ['outsider', null],
    ['guest', null],
  ] as const)('return the role for %s', async (name, expected) => {
    const { rows } = await queryAs<{ role: string | null }>(
      db,
      actors[name],
      'select public.current_member_role() as role',
    );
    expect(rows).toEqual([{ role: expected }]);
  });

  it('cannot be called by anon', async () => {
    expect(await attempt(anon, 'select public.current_member_role()')).toMatchObject(denied);
  });
});

// ---------------------------------------------------------------------
// Last-admin guard
// ---------------------------------------------------------------------

describe('last-admin guard', () => {
  const lastAdmin = { status: 'error', code: RAISE_EXCEPTION, message: LAST_ADMIN };

  it('block demoting every admin in one statement', async () => {
    await db.query(`update public.members set role = 'admin' where user_id = $1`, [ids.editor]);
    const result = await attempt(
      actors.admin,
      `update public.members set role = 'editor' where role = 'admin'`,
    );
    expect(result).toEqual(lastAdmin);
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from public.members where role = 'admin'`,
    );
    expect(rows[0]!.n).toBe(2);
  });

  it('block an upsert that would demote the last admin', async () => {
    const result = await attempt(
      actors.admin,
      `insert into public.members (user_id, role) values ($1, 'editor')
       on conflict (user_id) do update set role = excluded.role`,
      [ids.admin],
    );
    expect(result).toEqual(lastAdmin);
    const { rows } = await db.query<{ role: string }>(
      'select role from public.members where user_id = $1',
      [ids.admin],
    );
    expect(rows[0]!.role).toBe('admin');
  });

  it('allow an upsert that demotes an admin while another remains', async () => {
    await db.query(`update public.members set role = 'admin' where user_id = $1`, [ids.editor]);
    const result = await attempt(
      actors.admin,
      `insert into public.members (user_id, role) values ($1, 'editor')
       on conflict (user_id) do update set role = excluded.role`,
      [ids.admin],
    );
    expect(result).toEqual(ok(1));
  });

  it('block deleting the last admin', async () => {
    const result = await attempt(actors.admin, 'delete from public.members where user_id = $1', [
      ids.admin,
    ]);
    expect(result).toEqual(lastAdmin);
  });

  it('block demoting the last admin to editor', async () => {
    const result = await attempt(
      actors.admin,
      'update public.members set role = $1 where user_id = $2',
      ['editor', ids.admin],
    );
    expect(result).toEqual(lastAdmin);
  });

  it('block removing every admin in one statement', async () => {
    await db.query(`update public.members set role = 'admin' where user_id = $1`, [ids.editor]);
    const result = await attempt(actors.admin, `delete from public.members where role = 'admin'`);
    expect(result).toEqual(lastAdmin);
  });

  it('allow demoting an admin while another admin remains', async () => {
    await db.query(`update public.members set role = 'admin' where user_id = $1`, [ids.editor]);
    const result = await attempt(
      actors.admin,
      `update public.members set role = 'editor' where user_id = $1`,
      [ids.admin],
    );
    expect(result).toEqual(ok(1));
    // Now the editor is the only admin and is protected in turn.
    expect(
      await attempt(actors.editor, 'delete from public.members where user_id = $1', [ids.editor]),
    ).toEqual(lastAdmin);
  });

  it('allow renaming the last admin', async () => {
    const result = await attempt(
      actors.admin,
      `update public.members set role = 'admin', display_name = 'Renamed' where user_id = $1`,
      [ids.admin],
    );
    expect(result).toEqual(ok(1));
  });

  it('apply to the table owner too', async () => {
    await expect(
      db.query('delete from public.members where user_id = $1', [ids.admin]),
    ).rejects.toThrow(LAST_ADMIN);
  });

  it('block deleting the auth user of the last admin', async () => {
    await expect(db.query('delete from auth.users where id = $1', [ids.admin])).rejects.toThrow(
      LAST_ADMIN,
    );
  });
});

// ---------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------

describe('claim_first_admin()', () => {
  beforeEach(async () => {
    await db.exec('truncate public.members');
  });

  it('make the caller admin when there are no members', async () => {
    await queryAs(db, actors.outsider, 'select public.claim_first_admin()');
    const { rows } = await db.query<{ user_id: string; role: string }>(
      'select user_id, role from public.members',
    );
    expect(rows).toEqual([{ user_id: ids.outsider, role: 'admin' }]);
    // The new admin now has full access.
    expect(
      await attempt(actors.outsider, 'select count(*)::int as n from public.recipes', [], 'count'),
    ).toEqual(ok(1));
  });

  it('work only once', async () => {
    await queryAs(db, actors.outsider, 'select public.claim_first_admin()');
    for (const actor of [actors.outsider, actors.editor]) {
      expect(await attempt(actor, 'select public.claim_first_admin()')).toMatchObject({
        status: 'error',
        code: INSUFFICIENT_PRIVILEGE,
        message: 'this household already has members',
      });
    }
    const { rows } = await db.query('select 1 from public.members');
    expect(rows).toHaveLength(1);
  });

  it('fail when any member exists, even a non-admin', async () => {
    await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [
      ids.editor2,
    ]);
    expect(await attempt(actors.outsider, 'select public.claim_first_admin()')).toMatchObject({
      status: 'error',
      message: 'this household already has members',
    });
  });

  it('cannot be called by anon', async () => {
    expect(await attempt(anon, 'select public.claim_first_admin()')).toMatchObject(denied);
    const { rows } = await db.query('select 1 from public.members');
    expect(rows).toHaveLength(0);
  });

  it('refuse an anonymous sign-in', async () => {
    expect(await attempt(actors.guest, 'select public.claim_first_admin()')).toMatchObject({
      status: 'error',
      message: 'anonymous users cannot claim admin',
    });
  });

  it('refuse a request with no user id', async () => {
    const run = asActor(db, actors.outsider, async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', '{"role":"authenticated"}', true)`);
      await tx.query('select public.claim_first_admin()');
    });
    await expect(run).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
      message: 'sign in before claiming admin',
    });
  });

  /** Claim as the outsider in a transaction at the given isolation level. */
  const claimAt = (level: string) =>
    db.transaction(async (tx) => {
      // Must come first: the level is fixed by the transaction's first query.
      await tx.query(`set transaction isolation level ${level}`);
      await tx.query(
        `select set_config('role', 'authenticated', true),
                set_config('request.jwt.claims', $1, true)`,
        [JSON.stringify({ role: 'authenticated', sub: ids.outsider })],
      );
      await tx.query('select public.claim_first_admin()');
    });

  // Under repeatable read and serializable the check after the lock reuses
  // a snapshot taken before the lock, so two callers could both win (#158).
  it.each(['repeatable read', 'serializable'])('refuse to claim at %s', async (level) => {
    await expect(claimAt(level)).rejects.toMatchObject({
      code: '0A000',
      message: 'claim admin at the read committed isolation level',
    });
    const { rows } = await db.query('select 1 from public.members');
    expect(rows).toHaveLength(0);
  });

  it('claim at an explicit read committed level', async () => {
    await claimAt('read committed');
    const { rows } = await db.query<{ user_id: string; role: string }>(
      'select user_id, role from public.members',
    );
    expect(rows).toEqual([{ user_id: ids.outsider, role: 'admin' }]);
  });

  it.each(['repeatable read', 'serializable'])(
    'still say the household has members at %s',
    async (level) => {
      await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [
        ids.admin,
      ]);
      await expect(claimAt(level)).rejects.toMatchObject({
        code: INSUFFICIENT_PRIVILEGE,
        message: 'this household already has members',
      });
    },
  );

  it('is reported by can_claim_first_admin()', async () => {
    const check = async (actor: Actor) =>
      (await queryAs<{ can: boolean }>(db, actor, 'select public.can_claim_first_admin() as can'))
        .rows[0]!.can;
    expect(await check(actors.outsider)).toBe(true);
    expect(await check(actors.guest)).toBe(false);
    await queryAs(db, actors.outsider, 'select public.claim_first_admin()');
    expect(await check(actors.editor)).toBe(false);
    expect(await attempt(anon, 'select public.can_claim_first_admin()')).toMatchObject(denied);
  });
});

// ---------------------------------------------------------------------
// service_role
// ---------------------------------------------------------------------

// The secret key maps to service_role, which bypasses RLS on the platform.
// It holds no right on any table, view, or sequence in public. It reaches
// data only through the security definer functions of grocery-sync and
// Add recipes (issue #152). grocery-sync.test.ts and add-recipes.test.ts check
// those paths.
const SERVICE_FUNCTIONS = [
  'recipes_ask_replace',
  'recipes_begin',
  'recipes_catalog',
  'recipes_record_failure',
  'recipes_record_import',
  'recipes_replace_recipe',
  'recipes_save_recipe',
  'recipes_save_source',
  'grocery_sync_pull_v2',
  'grocery_sync_push_v2',
];

describe('service_role', () => {
  it.each(Object.keys(contentTables))('is denied every row on %s', async (table) => {
    const spec = contentTables[table as keyof typeof contentTables];
    const [insertSql, insertParams] = spec.insert;
    expect(await attempt(service, `select * from public.${table}`)).toMatchObject(denied);
    expect(await attempt(service, insertSql, [...insertParams])).toMatchObject(denied);
    expect(await attempt(service, spec.update)).toMatchObject(denied);
    expect(await attempt(service, `delete from public.${table}`)).toMatchObject(denied);
  });

  it('is denied every row on members', async () => {
    expect(await attempt(service, 'select * from public.members')).toMatchObject(denied);
    expect(
      await attempt(service, `insert into public.members (user_id, role) values ($1, 'editor')`, [
        ids.outsider,
      ]),
    ).toMatchObject(denied);
    expect(await attempt(service, `update public.members set display_name = 'x'`)).toMatchObject(
      denied,
    );
    expect(await attempt(service, 'delete from public.members')).toMatchObject(denied);
  });

  it('holds no right on any relation in public', async () => {
    const { rows } = await db.query<{ name: string }>(
      `select c.relname as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
         and has_table_privilege(
           'service_role', c.oid, 'select, insert, update, delete, truncate, references, trigger'
         )`,
    );
    expect(rows).toEqual([]);
    const columns = await db.query<{ name: string }>(
      `select table_name || '.' || column_name as name
       from information_schema.column_privileges
       where table_schema = 'public' and grantee = 'service_role'`,
    );
    expect(columns.rows).toEqual([]);
  });

  it('can execute only the function entry points in public', async () => {
    const { rows } = await db.query<{ name: string }>(
      `select p.proname as name
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and has_function_privilege('service_role', p.oid, 'execute')
       order by 1`,
    );
    expect(rows.map((row) => row.name)).toEqual([...SERVICE_FUNCTIONS].sort());
  });
});

// ---------------------------------------------------------------------
// Privileges and function settings
// ---------------------------------------------------------------------

describe('privileges', () => {
  const callable = [
    'public.current_member_role()',
    'public.claim_first_admin()',
    'public.can_claim_first_admin()',
  ];

  it.each(callable)('grant execute on %s to authenticated only', async (fn) => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role, has_function_privilege(r, $1, 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
      [fn],
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });

  it('grant no API role execute on the guard trigger function', async () => {
    const { rows } = await db.query<{ allowed: boolean }>(
      `select bool_or(has_function_privilege(r, 'public.members_keep_last_admin()', 'execute'))
         as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r`,
    );
    expect(rows[0]!.allowed).toBe(false);
  });

  // Issue #317: AGENTS.md rule 5. A function in public that anon or PUBLIC
  // can run is a hole, even a trigger function.
  // The one exception is shared_recipe(), the public share-link lookup (#282).
  it('let anon execute only shared_recipe in public', async () => {
    const { rows } = await db.query<{ fn: string }>(
      `select p.oid::regprocedure::text as fn
       from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and has_function_privilege('anon', p.oid, 'execute')
       order by 1`,
    );
    expect(rows.map((row) => row.fn)).toEqual(['shared_recipe(text,text)']);
  });

  it('give PUBLIC execute on no function in public', async () => {
    const { rows } = await db.query<{ fn: string }>(
      `select p.oid::regprocedure::text as fn
       from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where p.pronamespace = 'public'::regnamespace
         and a.grantee = 0 and a.privilege_type = 'EXECUTE'
       order by 1`,
    );
    expect(rows.map((row) => row.fn)).toEqual([]);
  });

  it('grant no API role execute on set_updated_at(), which triggers still run', async () => {
    const { rows } = await db.query<{ allowed: boolean }>(
      `select bool_or(has_function_privilege(r, 'public.set_updated_at()', 'execute')) as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r`,
    );
    expect(rows[0]!.allowed).toBe(false);
  });

  it('grant anon no privilege on any public table', async () => {
    const { rows } = await db.query<{ table_name: string }>(
      `select c.relname as table_name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and (has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
              or has_any_column_privilege('anon', c.oid, 'select, insert, update, references'))`,
    );
    expect(rows).toEqual([]);
  });

  it('enable row level security on every public table', async () => {
    const { rows } = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it('pin an empty search_path on every public function', async () => {
    const { rows } = await db.query<{ proname: string; config: string[] | null }>(
      `select p.proname, p.proconfig as config
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' order by p.proname`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const row of rows) expect(row.config, row.proname).toContain('search_path=""');
  });
});

describe('set_updated_at()', () => {
  it.each([
    ['members', 'members_set_updated_at', `user_id = '${ids.editor}'`, `display_name = 'New'`],
    ['recipes', 'recipes_set_updated_at', 'true', `notes = 'New'`],
  ])('still stamps updated_at on %s', async (table, trigger, where, change) => {
    // Backdate the row with the trigger off, so the update must move it.
    await db.exec(`
      alter table public.${table} disable trigger ${trigger};
      update public.${table} set updated_at = now() - interval '1 day' where ${where};
      alter table public.${table} enable trigger ${trigger};
    `);
    const result = await attempt(
      actors.admin,
      `update public.${table} set ${change} where ${where}`,
    );
    expect(result).toEqual(ok(1));
    const { rows } = await db.query<{ fresh: boolean }>(
      `select updated_at > now() - interval '1 minute' as fresh from public.${table} where ${where}`,
    );
    expect(rows).toEqual([{ fresh: true }]);
  });
});
