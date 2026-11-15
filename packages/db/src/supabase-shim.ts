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
 * - the default execute privilege on new functions in `public`, as on the
 *   platform.
 *
 * It deliberately sets NO default privileges on new tables or sequences.
 * Supabase no longer grants those to the API roles for projects, so new
 * tables are not exposed automatically. A migration must grant what it
 * needs, and a migration that forgets fails in tests instead of passing
 * here and failing in production.
 *
 * Known differences from the platform:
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
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;
`;
