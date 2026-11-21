-- Stop default grants to anon and authenticated in public (issue #280).
--
-- On a Supabase project the default privileges of postgres (the role
-- that applies migrations) in public grant all on new tables,
-- sequences, and functions to anon and authenticated. Migration
-- 20261121190000_service_role_reach already took service_role out of
-- those defaults (#152). Every Beryl migration revokes and grants object
-- by object, so nothing is exposed today. But a new table whose
-- migration forgets to revoke would be open to the publishable key,
-- fully so while its row-level security is off.
--
-- This migration changes the default privileges of postgres in public
-- so a new table, view, sequence, or function grants anon and
-- authenticated nothing. A migration must grant what it needs.
--
-- Existing objects do not change. Default privileges apply only when an
-- object is created. Every table, view, and function in public already
-- has its own access list, set by its migration.
--
-- Not changed here:
--
-- - EXECUTE for PUBLIC on new functions. Postgres grants it by its
--   built-in global default, not by the per-schema entry. A per-schema
--   revoke from public has no effect, and a global one would change
--   functions postgres creates in every schema. Each migration still
--   revokes execute from public and anon on each new function (rule 5
--   in CLAUDE.md). Until it does, anon and authenticated can run the
--   function through PUBLIC.
-- - The default privileges of supabase_admin in public. They still grant
--   all on new tables, sequences, and functions to anon, authenticated,
--   and service_role. postgres is not a member of supabase_admin, so it
--   cannot change them, and the statement would fail on production. No
--   object in public is owned by supabase_admin. Keep extensions in the
--   extensions schema.

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;
