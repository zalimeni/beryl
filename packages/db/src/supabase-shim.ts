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
 * - the default privileges Supabase gives the API roles on the `public`
 *   schema, so tests exercise RLS rather than missing grants.
 */
export const supabaseShimSql = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key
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
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
`;
