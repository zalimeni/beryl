import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigration, createMigratedDb } from './migrated-db';
import { createAuthUser, queryAs, user } from './rls';

// Tests for 20261122030000_drop_groceries_role.sql (issue #303).

const MIGRATION = '20261122030000_drop_groceries_role.sql';
const INVALID_TEXT_REPRESENTATION = '22P02';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  groceriesDevice: '70000000-0000-4000-8000-000000000001',
  editorDevice: '70000000-0000-4000-8000-000000000002',
};

const hex = (c: string) => c.repeat(64);

async function rows<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

describe('the data move', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedDb({ before: MIGRATION });
    for (const id of [ids.admin, ids.editor, ids.groceries]) await createAuthUser(db, id);
    await db.query(
      `insert into public.members (user_id, role) values
         ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
      [ids.admin, ids.editor, ids.groceries],
    );
    await db.query(
      `insert into public.grocery_devices (id, name, token_hash, created_by, role) values
         ($1, 'Shop phone', $2, $3, 'groceries'),
         ($4, 'Share phone', $5, $3, 'editor')`,
      [ids.groceriesDevice, hex('a'), ids.admin, ids.editorDevice, hex('b')],
    );
    await applyMigration(db, MIGRATION);
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it('removes a groceries member and keeps the others as they were', async () => {
    expect(
      await rows(db, 'select user_id, role::text as role from public.members order by role'),
    ).toEqual([
      { user_id: ids.admin, role: 'admin' },
      { user_id: ids.editor, role: 'editor' },
    ]);
  });

  it.each([
    [ids.groceriesDevice, 'sync'],
    [ids.editorDevice, 'capture'],
  ])('moves device %s to purpose %s', async (id, purpose) => {
    expect(
      await rows(db, 'select purpose::text as purpose from public.grocery_devices where id = $1', [
        id,
      ]),
    ).toEqual([{ purpose }]);
  });
});

describe('after the migration', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedDb();
    for (const id of [ids.admin, ids.editor, ids.groceries]) await createAuthUser(db, id);
    await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [ids.admin]);
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it('leaves member_role with admin and editor only', async () => {
    expect(
      await rows(
        db,
        `select e.enumlabel as label from pg_enum e
         where e.enumtypid = 'public.member_role'::regtype order by e.enumsortorder`,
      ),
    ).toEqual([{ label: 'admin' }, { label: 'editor' }]);
    expect(await rows(db, `select to_regtype('public.member_role_old') as t`)).toEqual([
      { t: null },
    ]);
  });

  it.each([
    ['members, directly', `insert into public.members (user_id, role) values ($1, 'groceries')`],
    [
      'add_member_by_email()',
      `select public.add_member_by_email('x@example.test', 'groceries', null) where $1::uuid is not null`,
    ],
  ])('refuses the groceries role in %s', async (_name, sql) => {
    await expect(queryAs(db, user(ids.admin), sql, [ids.groceries])).rejects.toMatchObject({
      code: INVALID_TEXT_REPRESENTATION,
    });
  });

  it('names no groceries role in any policy or function', async () => {
    expect(
      await rows(
        db,
        `select polname as name from pg_policy
         where pg_get_expr(polqual, polrelid) like '%groceries%'
            or pg_get_expr(polwithcheck, polrelid) like '%groceries%'
         union all
         select proname from pg_proc
         where pronamespace = 'public'::regnamespace and prosrc like '%''groceries''%'`,
      ),
    ).toEqual([]);
  });

  // Execute grants on every function this migration created or replaced.
  it.each<[string, string[]]>([
    ['current_member_role()', ['authenticated']],
    ['add_member_by_email(text, public.member_role, text)', ['authenticated']],
    ['grocery_last_sync()', ['authenticated']],
    ['grocery_sync_device(text)', []],
    ['recipes_device(text)', []],
  ])('grants execute on %s to %j only', async (signature, allowed) => {
    const grantees = await rows<{ grantee: string }>(
      db,
      `select case when a.grantee = 0 then 'public' else a.grantee::regrole::text end as grantee
       from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where p.oid = $1::regprocedure and a.privilege_type = 'EXECUTE'
         and a.grantee <> p.proowner
       order by 1`,
      [`public.${signature}`],
    );
    expect(grantees.map((g) => g.grantee)).toEqual(allowed);
  });

  it.each([
    'current_member_role()',
    'add_member_by_email(text, public.member_role, text)',
    'grocery_last_sync()',
    'grocery_sync_device(text)',
    'recipes_device(text)',
  ])('keeps %s security definer with an empty search_path', async (signature) => {
    expect(
      await rows(
        db,
        `select prosecdef as definer, proconfig as config from pg_proc where oid = $1::regprocedure`,
        [`public.${signature}`],
      ),
    ).toEqual([{ definer: true, config: ['search_path=""'] }]);
  });

  it('gives service_role execute on the Edge Function RPCs and nothing else in public', async () => {
    expect(
      await rows(
        db,
        `select p.oid::regprocedure::text as fn from pg_proc p
         where p.pronamespace = 'public'::regnamespace
           and has_function_privilege('service_role', p.oid, 'execute')
         order by 1`,
      ),
    ).toEqual(
      [
        'grocery_sync_pull(text,integer)',
        'grocery_sync_pull_v2(text,integer)',
        'grocery_sync_push(text,jsonb,uuid[])',
        'grocery_sync_push_v2(text,text,jsonb,jsonb)',
        'recipes_ask_replace(text,uuid,text[])',
        'recipes_begin(text,text[])',
        'recipes_catalog(text)',
        'recipes_record_failure(text,text,text,text,text)',
        'recipes_record_import(text,uuid)',
        'recipes_replace_recipe(text,uuid,text[],jsonb,jsonb,text,text)',
        'recipes_save_recipe(text,jsonb,jsonb,boolean)',
        'recipes_save_source(text,uuid,text,text)',
      ].map((fn) => ({ fn })),
    );
  });

  it.each(['anon', 'service_role'])(
    'gives %s no right on members or grocery_devices',
    async (role) => {
      expect(
        await rows(
          db,
          `select t from unnest(array['public.members', 'public.grocery_devices']) as t
         where has_table_privilege($1, t, 'select, insert, update, delete, truncate, references, trigger')
            or has_any_column_privilege($1, t, 'select, insert, update, references')`,
          [role],
        ),
      ).toEqual([]);
    },
  );

  it.each<[string, string, string[]]>([
    ['members', 'role', ['INSERT', 'SELECT', 'UPDATE']],
    ['grocery_devices', 'purpose', ['INSERT', 'SELECT']],
  ])('keeps the column grants of %s.%s for authenticated', async (table, column, expected) => {
    const found = await rows<{ p: string }>(
      db,
      `select privilege_type as p from information_schema.column_privileges
       where table_schema = 'public' and table_name = $1 and column_name = $2
         and grantee = 'authenticated'
       order by 1`,
      [table, column],
    );
    expect(found.map((r) => r.p)).toEqual(expected);
  });

  it('keeps the last-admin guard', async () => {
    await expect(
      db.query(`update public.members set role = 'editor' where user_id = $1`, [ids.admin]),
    ).rejects.toMatchObject({ message: 'cannot remove or demote the last admin' });
  });
});
