import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

/*
 * The export login, fixture_export (issue #85). It must read the export view
 * and nothing else. These tests run statements as that role with SET ROLE,
 * the way Postgres applies its rights after a login. Role settings such as
 * default_transaction_read_only apply only at login, so they are checked in
 * the catalog instead.
 */

const INSUFFICIENT_PRIVILEGE = '42501';
const ROLE = 'fixture_export';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  recipe: '10000000-0000-4000-8000-000000000001',
  privateRecipe: '10000000-0000-4000-8000-000000000002',
  line: '50000000-0000-4000-8000-000000000001',
  line2: '50000000-0000-4000-8000-000000000002',
  privateLine: '50000000-0000-4000-8000-000000000003',
};

type Outcome = { status: 'ok'; rows: unknown[] } | { status: 'error'; code: string };

let db: PGlite;

/** Run one statement as the export role, in a transaction that is rolled back. */
async function asExporter(sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const rows = await db.transaction(async (tx) => {
      await tx.query(
        `select set_config('role', $1, true), set_config('request.jwt.claims', '', true)`,
        [ROLE],
      );
      const result = await tx.query(sql, params);
      await tx.rollback();
      return result.rows;
    });
    return { status: 'ok', rows: rows ?? [] };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      return { status: 'error', code: (error as { code: string }).code };
    }
    throw error;
  }
}

const denied = { status: 'error', code: INSUFFICIENT_PRIVILEGE };

async function seedCorrection(lineId: string, kind = 'confirmed_right'): Promise<void> {
  await db.query(
    `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, corrected, kind, flag_reasons)
     values ($1, '2', '{"quantity": 2}'::jsonb, $2::jsonb, $3::public.correction_kind, '{alternative}')`,
    [lineId, kind === 'reported_wrong' ? null : '{"quantity": 2}', kind],
  );
}

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, ids.admin);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.recipes, public.canonical_ingredients,
      public.parse_corrections cascade;
  `);
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [ids.admin]);
  await db.query(
    `insert into public.recipes (id, title, exclude_from_fixtures)
     values ($1, 'Open recipe', false), ($2, 'Private recipe', true)`,
    [ids.recipe, ids.privateRecipe],
  );
  await db.query(
    `insert into public.recipe_ingredients (id, recipe_id, position, original_text)
     values ($1, $4, 0, '2 cups flour'), ($2, $4, 1, '1 onion'), ($3, $5, 0, '3 secret herbs')`,
    [ids.line, ids.line2, ids.privateLine, ids.recipe, ids.privateRecipe],
  );
  await seedCorrection(ids.line);
  await seedCorrection(ids.line2, 'reported_wrong');
  await seedCorrection(ids.privateLine);
});

afterAll(async () => {
  await db.close();
});

describe('the fixture_export role', () => {
  it('cannot log in, inherits nothing, and has no special attributes', async () => {
    const { rows } = await db.query(
      `select rolcanlogin, rolinherit, rolsuper, rolcreaterole, rolcreatedb, rolreplication,
              rolbypassrls, rolconnlimit
       from pg_roles where rolname = $1`,
      [ROLE],
    );
    expect(rows).toEqual([
      {
        rolcanlogin: false,
        rolinherit: false,
        rolsuper: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        rolbypassrls: false,
        rolconnlimit: 3,
      },
    ]);
  });

  it('is a member of no other role', async () => {
    const { rows } = await db.query(
      `select m.roleid::regrole::text as role from pg_auth_members m
       join pg_roles r on r.oid = m.member where r.rolname = $1`,
      [ROLE],
    );
    expect(rows).toEqual([]);
  });

  it('defaults to read-only transactions with timeouts', async () => {
    const { rows } = await db.query<{ setconfig: string[] }>(
      `select s.setconfig from pg_db_role_setting s
       join pg_roles r on r.oid = s.setrole where r.rolname = $1 and s.setdatabase = 0`,
      [ROLE],
    );
    expect(rows[0]?.setconfig.sort()).toEqual([
      'default_transaction_read_only=on',
      'idle_in_transaction_session_timeout=60s',
      'statement_timeout=30s',
    ]);
  });
});

describe('reading the export view as fixture_export', () => {
  it('returns only exportable rows, with the seven documented columns', async () => {
    const result = await asExporter(
      'select * from public.fixture_export_lines order by original_text',
    );
    expect(result.status).toBe('ok');
    const rows = (result as { rows: Record<string, unknown>[] }).rows;
    expect(rows.map((r) => r.original_text)).toEqual(['1 onion', '2 cups flour']);
    expect(Object.keys(rows[0]!)).toEqual([
      'original_text',
      'parsed',
      'corrected',
      'kind',
      'parser_version',
      'flag_reasons',
      'created_on',
    ]);
  });

  it('gives nothing from a recipe flagged private, and drops rows when the flag goes on', async () => {
    const lines = async () =>
      (
        (await asExporter('select original_text from public.fixture_export_lines')) as {
          rows: { original_text: string }[];
        }
      ).rows.map((r) => r.original_text);
    expect(await lines()).not.toContain('3 secret herbs');
    await db.query('update public.recipes set exclude_from_fixtures = true where id = $1', [
      ids.recipe,
    ]);
    expect(await lines()).toEqual([]);
  });

  it('gives the UTC date of each row', async () => {
    await db.query(`update public.parse_corrections set created_at = '2026-03-04 23:30:00-05'`);
    const result = (await asExporter(
      'select distinct created_on::text as d from public.fixture_export_lines',
    )) as { rows: { d: string }[] };
    expect(result.rows).toEqual([{ d: '2026-03-05' }]);
  });

  it('can ask for rows since a date, and the planner can use the partial index', async () => {
    const plan = await db.transaction(async (tx) => {
      await tx.query(`select set_config('role', $1, true)`, [ROLE]);
      await tx.query('set local enable_seqscan = off');
      const { rows } = await tx.query<{ 'QUERY PLAN': string }>(
        `explain select * from public.fixture_export_lines where created_on >= date '2026-01-01'`,
      );
      return rows.map((r) => r['QUERY PLAN']).join('\n');
    });
    expect(plan).toContain('parse_corrections_export_created_on_idx');
  });
});

describe('everything else is closed to fixture_export', () => {
  it.each([
    'original_text',
    'parsed',
    'corrected',
    'kind',
    'parser_version',
    'flag_reasons',
    'created_on',
    'exportable',
  ])('may read %s of exportable rows only', async (column) => {
    const result = await asExporter(`select ${column} from public.parse_corrections`);
    expect(result).toMatchObject({ status: 'ok' });
    expect((result as { rows: unknown[] }).rows).toHaveLength(2);
  });

  it.each(['id', 'recipe_id', 'recipe_ingredient_id', 'created_by', 'created_at', '*'])(
    'cannot select %s of parse_corrections',
    async (column) => {
      expect(await asExporter(`select ${column} from public.parse_corrections`)).toEqual(denied);
    },
  );

  it('cannot read any other table or view in public, or auth.users', async () => {
    const { rows } = await db.query<{ name: string }>(
      `select format('%I.%I', n.nspname, c.relname) as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f')
         and c.relname not in ('parse_corrections', 'fixture_export_lines')
       order by 1`,
    );
    const names = [...rows.map((r) => r.name), 'auth.users'];
    expect(names).toEqual(
      expect.arrayContaining(['public.recipes', 'public.recipe_ingredients', 'public.members']),
    );
    for (const name of names) {
      expect(await asExporter(`select 1 from ${name} limit 1`), name).toEqual(denied);
    }
  });

  it('has no right on any table other than its own three', async () => {
    const { rows } = await db.query(
      `select format('%I.%I', n.nspname, c.relname) as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname not in ('pg_catalog', 'information_schema')
         and c.relkind in ('r', 'v', 'm', 'p', 'f', 'S')
         and (has_table_privilege($1, c.oid, 'select, insert, update, delete, truncate, references, trigger')
              or has_any_column_privilege($1, c.oid, 'select, insert, update, references'))
       order by 1`,
      [ROLE],
    );
    expect(rows).toEqual([
      { name: 'fixture_export_api.fixture_export_import_fixes' },
      { name: 'public.fixture_export_lines' },
      { name: 'public.parse_corrections' },
    ]);
  });

  it.each([
    `insert into public.parse_corrections (recipe_ingredient_id, parser_version, parsed, kind)
       values ('${ids.line}', '2', '{}', 'reported_wrong')`,
    `update public.parse_corrections set parser_version = '9'`,
    'delete from public.parse_corrections',
    'truncate public.parse_corrections',
    'delete from public.fixture_export_lines',
    `insert into public.recipes (title) values ('x')`,
    `update public.recipes set title = 'x'`,
    'create table public.planted (id int)',
  ])('cannot write: %s', async (sql) => {
    expect(await asExporter(sql)).toEqual(denied);
  });

  it('can run no function in public', async () => {
    const { rows } = await db.query<{ name: string }>(
      `select p.oid::regprocedure::text as name
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and has_function_privilege($1, p.oid, 'execute')`,
      [ROLE],
    );
    expect(rows).toEqual([]);
  });

  it.each([
    'select public.current_member_role()',
    'select public.household_today()',
    `select public.record_line_correction('${ids.line}', 'reported_wrong', '{}', null, '2', '{}')`,
    'select auth.uid()',
  ])('is refused: %s', async (sql) => {
    expect(await asExporter(sql)).toEqual(denied);
  });

  it('cannot use any schema but public and its own export schema, and cannot create in any', async () => {
    const { rows } = await db.query(
      `select nspname,
              has_schema_privilege($1, oid, 'usage') as usage,
              has_schema_privilege($1, oid, 'create') as create
       from pg_namespace
       where nspname not in ('pg_catalog', 'information_schema') and nspname not like 'pg\\_%'
       order by 1`,
      [ROLE],
    );
    expect(rows).toEqual([
      { nspname: 'auth', usage: false, create: false },
      { nspname: 'fixture_export_api', usage: true, create: false },
      { nspname: 'public', usage: true, create: false },
      { nspname: 'storage', usage: false, create: false },
    ]);
  });
});

describe('the API roles still cannot read the export view', () => {
  const actors: [string, Actor][] = [
    ['anon', anon],
    ['authenticated admin', user(ids.admin)],
    ['service_role', service],
  ];

  it.each(actors)('%s is denied', async (_name, actor) => {
    await expect(
      queryAs(db, actor, 'select * from public.fixture_export_lines'),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });

  it('an admin still reads the base table, created_on included', async () => {
    const { rows } = await queryAs(
      db,
      user(ids.admin),
      'select created_on from public.parse_corrections',
    );
    expect(rows).toHaveLength(3);
  });
});

describe('fixture_export_lines after the rebuild', () => {
  it('still runs with the reader rights', async () => {
    const { rows } = await db.query<{ reloptions: string[] }>(
      `select reloptions from pg_class where oid = 'public.fixture_export_lines'::regclass`,
    );
    expect(rows[0]?.reloptions).toContain('security_invoker=true');
  });

  it('created_on is generated and cannot be written', async () => {
    await expect(
      db.query(`update public.parse_corrections set created_on = date '2000-01-01'`),
    ).rejects.toThrow();
  });
});
