-- A read-only login for the corrections export.
--
-- A scheduled GitHub workflow copies exportable corrections into the repo as
-- test fixtures (issue #85). It connects with a dedicated role that can read
-- the export view and nothing else. This migration adds:
--
-- 1. parse_corrections.created_on: the UTC date of created_at, as a stored
--    generated column, with a partial index for "rows since a date". The
--    export view now reads this column, so the export role never needs the
--    full timestamp.
-- 2. fixture_export_lines, rebuilt on created_on. Same columns, same order,
--    same rows.
-- 3. The role fixture_export. It cannot log in yet. The owner turns login on
--    out of band, in the SQL editor, with a password that is never in the
--    repo. See docs/corrections-export.md.
-- 4. Grants and a policy so the role can read the view and nothing else.
--
-- What the role can do: select from public.fixture_export_lines, and select
-- the same columns (plus exportable) of exportable rows of
-- public.parse_corrections, which the view needs because it runs with the
-- reader's rights. Nothing else in public. No writes. No function in public.

-- ---------------------------------------------------------------------
-- parse_corrections.created_on
-- ---------------------------------------------------------------------

-- timezone(text, timestamptz) and timestamp::date are both immutable, so the
-- expression may be a generated column. Adding a stored column rewrites the
-- table once. The table is small.
alter table public.parse_corrections
  add column created_on date
  generated always as ((created_at at time zone 'UTC')::date) stored;

comment on column public.parse_corrections.created_on is
  'UTC date of created_at, with no time of day. Generated. The export view and the export role read this instead of created_at.';

-- The export asks for exportable rows on or after a date.
create index parse_corrections_export_created_on_idx
  on public.parse_corrections (created_on)
  where exportable;

-- ---------------------------------------------------------------------
-- View: fixture_export_lines
-- ---------------------------------------------------------------------

-- The same columns, in the same order, with the same types and rows as in
-- 20261115080000_parse_corrections.sql. Only the source of created_on
-- changes: the generated column instead of an expression on created_at. So a
-- reader of the view needs select on created_on, not on created_at.
create or replace view public.fixture_export_lines
with (security_invoker = true) as
  select
    pc.original_text,
    pc.parsed,
    pc.corrected,
    pc.kind,
    pc.parser_version,
    pc.flag_reasons,
    pc.created_on
  from public.parse_corrections as pc
  where pc.exportable;

comment on view public.fixture_export_lines is
  'Corrections that may be shared as test data: the line text, the readings, the kind, the parser version, the flag reasons, and the UTC date. No ids, no person, no recipe. Only exportable rows. Readable only by the fixture_export role.';
comment on column public.fixture_export_lines.created_on is
  'UTC date of the correction. No time of day.';

-- ---------------------------------------------------------------------
-- Role: fixture_export
-- ---------------------------------------------------------------------

-- nologin: nobody can connect as it until the owner runs
--   alter role fixture_export with login password '...';
-- in the SQL editor. noinherit: it would not inherit rights even if it were
-- ever made a member of another role.
--
-- If the role already exists, it is kept as it is, but only if it is safe:
-- no superuser, createrole, createdb, replication, or bypassrls attribute,
-- and no membership in any other role. Otherwise the migration stops.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'fixture_export') then
    create role fixture_export nologin noinherit;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_roles as r
    where r.rolname = 'fixture_export'
      and (r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication
           or r.rolbypassrls or r.rolinherit)
  ) then
    raise exception 'role fixture_export exists with unsafe attributes';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_auth_members as m
    join pg_catalog.pg_roles as r on r.oid = m.member
    where r.rolname = 'fixture_export'
  ) then
    raise exception 'role fixture_export is a member of another role';
  end if;
end
$$;

comment on role fixture_export is
  'Read-only login for the corrections export workflow. Reads public.fixture_export_lines only. Login is off until the owner sets a password. See docs/corrections-export.md.';

-- Defaults for every session of the role. A session can change these for
-- itself, so they are a safety net, not the boundary. The boundary is the
-- grants below.
alter role fixture_export set default_transaction_read_only = on;
alter role fixture_export set statement_timeout = '30s';
alter role fixture_export set idle_in_transaction_session_timeout = '60s';
alter role fixture_export connection limit 3;

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

-- Start from nothing on the objects this migration touches.
revoke all on schema public from fixture_export;
revoke all on table public.parse_corrections, public.fixture_export_lines
  from fixture_export;

grant usage on schema public to fixture_export;
grant select on table public.fixture_export_lines to fixture_export;

-- The view runs with the reader's rights (security_invoker), so the reader
-- needs select on the columns the view reads. That is the seven exported
-- columns' sources and exportable. Not id, recipe_id, recipe_ingredient_id,
-- created_by, or created_at.
grant select (original_text, parsed, corrected, kind, parser_version, flag_reasons,
              created_on, exportable)
  on table public.parse_corrections to fixture_export;

-- Row-level security: the role sees exportable rows only, whether it reads
-- the view or the table. No insert, update, or delete policy exists for it.
create policy parse_corrections_select_fixture_export on public.parse_corrections
  for select to fixture_export
  using (exportable);

-- Every function in public revokes execute from public, except
-- set_updated_at, which the role would otherwise get through the public
-- pseudo-role. It is a trigger function; triggers do not check execute, and
-- the API roles keep their own grants. New functions get execute for public
-- by default, so each migration must revoke it, as the house style does. A
-- test in packages/db checks that the export role can run no function in
-- public.
revoke execute on function public.set_updated_at() from public;
