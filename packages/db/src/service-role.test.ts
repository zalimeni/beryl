import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';

// Issue #152: service_role (the secret key) reaches nothing in public by
// default. The shim sets no default privileges on tables or sequences, but
// production does: postgres grants all on new tables, sequences, and
// functions in public to anon, authenticated, and service_role. This file
// reproduces that before the migrations run, so the test proves the
// migration removes service_role from those defaults.
const PLATFORM_DEFAULTS = `
alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
`;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb({ preludeSql: PLATFORM_DEFAULTS });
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

const checks = [
  [
    'zz_new_table',
    `select has_table_privilege($1, 'public.zz_new_table',
       'select, insert, update, delete, truncate, references, trigger') as v`,
  ],
  [
    'zz_new_view',
    `select has_table_privilege($1, 'public.zz_new_view', 'select, insert, update, delete') as v`,
  ],
  [
    'zz_new_sequence',
    `select has_sequence_privilege($1, 'public.zz_new_sequence', 'usage, select, update') as v`,
  ],
] as const;

describe('default privileges in public after the migrations', () => {
  it.each(checks)('give service_role nothing on a new %s', async (_name, sql) => {
    expect(await privilege(sql, 'service_role')).toBe(false);
  });

  // Only service_role changes. The other API roles keep the platform
  // defaults, which each migration revokes table by table.
  it.each(checks)('leave authenticated as it was on a new %s', async (_name, sql) => {
    expect(await privilege(sql, 'authenticated')).toBe(true);
  });

  it('do not grant service_role execute on a new function once public is revoked', async () => {
    await db.exec(
      'revoke execute on function public.zz_new_function() from public, anon, authenticated',
    );
    expect(
      await privilege(
        `select has_function_privilege($1, 'public.zz_new_function()', 'execute') as v`,
        'service_role',
      ),
    ).toBe(false);
  });

  it('record no default grant to service_role for postgres in public', async () => {
    const { rows } = await db.query<{ type: string }>(
      `select d.defaclobjtype::text as type
       from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace
       where n.nspname = 'public' and d.defaclrole = 'postgres'::regrole
         and exists (
           select 1 from aclexplode(d.defaclacl) a where a.grantee = 'service_role'::regrole
         )`,
    );
    expect(rows).toEqual([]);
  });
});
