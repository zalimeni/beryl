-- Limit what the secret key can reach (issue #152).
--
-- The secret key maps to service_role, which bypasses row-level security.
-- Two Edge Functions use it: grocery-sync and capture. Each calls only
-- security definer functions through PostgREST:
--
-- - grocery-sync: grocery_sync_pull(), grocery_sync_push().
-- - capture: capture_begin(), capture_catalog(), capture_save_recipe(),
--   capture_record_failure().
--
-- Those functions run as their owner and check the device token hash, so
-- they need no table rights for service_role. The mcp function uses the
-- publishable key and the caller's own token. The web app has no secret
-- key. No tool or workflow uses it: the corrections export logs in with
-- its own read-only role.
--
-- Yet service_role kept select, insert, update, and delete on members,
-- recipes, recipe_ingredients, canonical_ingredients, ingredient_aliases,
-- preferences, preference_notes, attention_items, cooked_meals, and
-- plan_entries; select, insert, and delete on parse_corrections; select
-- and some column updates on household_settings; and select on the views
-- active_preference_notes and recipe_cook_stats. A fault in a function,
-- or a leaked key, reached all household data.
--
-- This migration:
--
-- 1. Revokes every table, view, and sequence right in public from
--    service_role. Revoking a table right also revokes its column rights.
--    Execute on the six functions above is untouched.
-- 2. Revokes execute on household_today() from service_role. It runs as
--    the caller and reads household_settings, so it could only fail now.
--    No server code calls it with the secret key. Also revokes execute on
--    is_tag_set(text[]), is_weekday_set(smallint[]), and set_updated_at()
--    from service_role. They are check-constraint and trigger helpers.
--    The six functions above run as postgres, which keeps execute, so
--    the constraints and triggers still work inside them. Postgres does
--    not check execute when a trigger fires.
-- 3. Changes the default privileges of postgres (the role that applies
--    migrations) in public, so new tables, sequences, and functions are
--    not granted to service_role. A migration that wants service_role to
--    reach something must grant it, as the grocery and capture migrations
--    already do for their functions.
--
-- Platform features are not affected: Auth, Storage, and Realtime use
-- their own roles and schemas; the dashboard and the GitHub integration
-- use postgres. Defaults set by supabase_admin are left alone; Beryl's
-- migrations never run as that role.
--
-- Note: the default privileges of supabase_admin in public still grant to
-- anon, authenticated, and service_role. No current object in public is
-- owned by supabase_admin, so they have no effect today. Keep extensions
-- in the extensions schema: an extension that creates objects in public
-- as supabase_admin would get those grants.

revoke all on all tables in schema public from service_role;
revoke all on all sequences in schema public from service_role;
revoke execute on function public.household_today() from service_role;
revoke execute on function public.is_tag_set(text[]) from service_role;
revoke execute on function public.is_weekday_set(smallint[]) from service_role;
revoke execute on function public.set_updated_at() from service_role;

alter default privileges for role postgres in schema public
  revoke all on tables from service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from service_role;
