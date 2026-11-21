import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';

// Issues #152 and #280: a new object in public grants the API roles
// nothing unless its migration grants it. The shim starts from the
// platform's default privileges (all on new tables, sequences, and
// functions for anon, authenticated, and service_role), so these tests
// prove the migrations remove them.
const apiRoles = ['anon', 'authenticated', 'service_role'] as const;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  await db.exec(`
    create table public.zz_new_table (id int primary key);
    create sequence public.zz_new_sequence;
    create view public.zz_new_view as select 1 as one;
    create function public.zz_new_function() returns int language sql as 'select 1';
  `);
}, 60_000);

afterAll(async () => {
  await db.close();
});

async function privilege(sql: string, role: string): Promise<boolean> {
  const { rows } = await db.query<{ v: boolean }>(sql, [role]);
  return rows[0]!.v;
}

const objects = [
  [
    'table',
    `select has_table_privilege($1, 'public.zz_new_table',
       'select, insert, update, delete, truncate, references, trigger')
     or has_any_column_privilege($1, 'public.zz_new_table', 'select, insert, update, references')
     as v`,
  ],
  [
    'view',
    `select has_table_privilege($1, 'public.zz_new_view',
       'select, insert, update, delete, truncate, references, trigger') as v`,
  ],
  [
    'sequence',
    `select has_sequence_privilege($1, 'public.zz_new_sequence', 'usage, select, update') as v`,
  ],
] as const;

const cases = apiRoles.flatMap((role) => objects.map(([kind, sql]) => [role, kind, sql] as const));

describe('default privileges in public after the migrations', () => {
  it.each(cases)('give %s nothing on a new %s', async (role, _kind, sql) => {
    expect(await privilege(sql, role)).toBe(false);
  });

  it('grant no API role execute on a new function by name', async () => {
    const { rows } = await db.query<{ grantee: string }>(
      `select a.grantee::regrole::text as grantee
       from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where p.oid = 'public.zz_new_function()'::regprocedure and a.grantee <> 0
         and a.grantee::regrole::text = any($1)`,
      [apiRoles],
    );
    expect(rows).toEqual([]);
  });

  // Postgres grants execute on a new function to PUBLIC by its global
  // default, which a per-schema default cannot remove. That is why each
  // migration revokes execute from public on its new functions.
  it.each(apiRoles)('let %s run a new function only through PUBLIC', async (role) => {
    const sql = `select has_function_privilege($1, 'public.zz_new_function()', 'execute') as v`;
    expect(await privilege(sql, role)).toBe(true);
    await db.exec('revoke execute on function public.zz_new_function() from public');
    try {
      expect(await privilege(sql, role)).toBe(false);
    } finally {
      await db.exec('grant execute on function public.zz_new_function() to public');
    }
  });

  it('record no default grant to an API role for postgres in public', async () => {
    const { rows } = await db.query<{ type: string; grantee: string }>(
      `select d.defaclobjtype::text as type, a.grantee::regrole::text as grantee
       from pg_default_acl d
       join pg_namespace n on n.oid = d.defaclnamespace,
       aclexplode(d.defaclacl) a
       where n.nspname = 'public' and d.defaclrole = 'postgres'::regrole
         and a.grantee <> 0 and a.grantee::regrole::text = any($1)`,
      [apiRoles],
    );
    expect(rows).toEqual([]);
  });
});
