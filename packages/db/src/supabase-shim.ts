/**
 * TEST ONLY. A minimal stand-in for the parts of a Supabase database that
 * the migrations rely on but that a plain Postgres (PGlite) lacks.
 *
 * Never copy this into supabase/migrations/. On a real Supabase project
 * these objects already exist and are managed by Supabase.
 *
 * It creates:
 * - the API roles `anon`, `authenticated`, and `service_role`;
 * - an `auth` schema with a minimal `auth.users` table;
 * - `auth.uid()` and `auth.jwt()`, which read the `request.jwt.claims`
 *   setting the same way Supabase's versions do;
 * - the default privileges of `postgres` in `public` as a new project
 *   has them (see `platformDefaultPrivilegesSql`).
 *
 * The migrations then change those defaults (#152, #280), so tests see
 * what production sees: a new object grants the API roles nothing unless
 * its migration grants it.
 *
 * Known differences from the platform:
 * - There is no `supabase_admin` role. On the platform its default
 *   privileges in `public` still grant all on new tables, sequences, and
 *   functions to `anon`, `authenticated`, and `service_role`. Migrations
 *   run as `postgres`, which cannot change them, and no object in
 *   `public` is owned by `supabase_admin`.
 * - PGlite deletes the empty `postgres` and `public` rows in
 *   `pg_default_acl`. On the platform they stay, as `{postgres=...}`.
 * - PGlite is a newer Postgres major version than production. Behaviour
 *   that changed between majors can differ.
 * - Security definer functions run as a superuser here (PGlite connects
 *   as one), but as the migration role (`postgres`) on the platform, which
 *   is not a superuser. A definer function that needs a privilege the
 *   migration role lacks would pass here and fail there.
 * - `auth.users` has only the columns the migrations read (`id`,
 *   `email`, `email_confirmed_at`, `is_anonymous`, `deleted_at`), with the
 *   platform's names and types. It has none of the platform's indexes or
 *   unique constraints, so tests can create two users with one email.
 * - `auth.uid()` and `auth.jwt()` are simplified versions of Supabase's.
 */
/**
 * The default privileges of `postgres` in `public` on a new Supabase
 * project, before any Beryl migration: all on new tables, sequences, and
 * functions for `anon`, `authenticated`, and `service_role`. New functions
 * also get `EXECUTE` for `PUBLIC` from Postgres itself. PGlite connects
 * as `postgres`, so these apply to every object the migrations create.
 */
export const platformDefaultPrivilegesSql = `
alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on functions to anon, authenticated, service_role;
`;

export const supabaseShimSql = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key,
  email varchar(255),
  email_confirmed_at timestamptz,
  is_anonymous boolean not null default false,
  deleted_at timestamptz
);

create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

grant usage on schema public to anon, authenticated, service_role;
${platformDefaultPrivilegesSql}`;
