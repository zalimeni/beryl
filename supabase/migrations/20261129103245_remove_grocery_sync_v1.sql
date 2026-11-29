-- Remove grocery sync contract v1 and the mirror (#300).
--
-- Contract v2 replaced v1 (#127, #297). No phone uses v1, and production
-- has no devices. The Edge Function no longer routes /v1/pull or /v1/push.
--
-- Dropped:
-- - grocery_sync_pull(text, integer) and
--   grocery_sync_push(text, jsonb, uuid[]): the v1 database calls.
-- - grocery_list_items: the mirror of the Reminders list. Its policy,
--   trigger, indexes, and grants go with it.
-- - grocery_queue.delivered_at and grocery_queue.delivered_device_id
--   (v2 writes status and claimed_device_id instead), their foreign key,
--   and the check grocery_queue_device_needs_delivered_at. The partial
--   index grocery_queue_pending_idx tested delivered_at and goes too.
--
-- Kept: grocery_sync_device(text). The v2 pull and push call it from
-- plpgsql, which records no dependency, so dropping it would pass this
-- migration and break every sync at run time.
--
-- Redefined: reset_household_data(). Its latest body
-- (20261129040000_grocery_basket.sql) deletes from grocery_list_items,
-- which plpgsql would only find at run time. It no longer does, and its
-- result no longer has the key grocery_mirror_items. Nothing reads it.
-- grocery_last_sync() reads only grocery_devices and needs no change.

-- ---------------------------------------------------------------------
-- 1. reset_household_data without the mirror
-- ---------------------------------------------------------------------

-- The definition of 20261129040000_grocery_basket.sql, unchanged except for
-- the mirror: its delete, its counter, and its result key. Signature,
-- security definer, search_path, the admin check first, the two advisory
-- locks, and the grants are as in that migration.
create or replace function public.reset_household_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_recipes integer;
  v_lines integer;
  v_plan integer;
  v_cooked integer;
  v_queue integer;
  v_purchases integer;
  v_attention integer;
  v_failed integer;
  v_corrections integer;
  v_pictures integer;
  v_runs integer;
begin
  -- Admin check first. A null role (no member row) is not 'admin'.
  if public.current_member_role() is distinct from 'admin'::public.member_role then
    raise exception 'only an admin can reset household data'
      using errcode = '42501';
  end if;

  -- The same locks, in the same order, as grocery_sync_push_v2() and
  -- grocery_queue_send(), so a push or a send in flight finishes first and
  -- none sees half a reset. A recipe saved at the same moment takes no
  -- lock and may survive.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_sync_push_v2', 0));
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_queue_send', 0));

  select pg_catalog.count(*) into v_pictures
  from public.recipes as r
  where r.image_path is not null;

  select pg_catalog.count(*) into v_failed
  from public.attention_items as a
  where a.kind = 'import_failed';

  delete from public.parse_corrections where true;
  get diagnostics v_corrections = row_count;

  delete from public.grocery_purchases where true;
  get diagnostics v_purchases = row_count;

  delete from public.grocery_queue_recipes where true;

  delete from public.grocery_queue where true;
  get diagnostics v_queue = row_count;

  delete from public.cooked_meals where true;
  get diagnostics v_cooked = row_count;

  -- Extras point at their main with on delete cascade; one statement
  -- removes every row, so the order inside the table does not matter.
  delete from public.plan_entries where true;
  get diagnostics v_plan = row_count;

  delete from public.attention_items where true;
  get diagnostics v_attention = row_count;

  -- The import log, children first.
  delete from public.import_run_ingredients where true;
  delete from public.import_run_recipes where true;
  delete from public.import_runs where true;
  get diagnostics v_runs = row_count;

  -- The stock answers (#376). No count in the result: the body and the
  -- result keys stay as they were.
  delete from public.pantry_checks where true;

  -- The grocery basket (#390). Its rows would also go with the recipes, but
  -- the delete says so. No count in the result either.
  delete from public.grocery_basket where true;

  -- The source data of imported recipes.
  delete from public.recipe_sources where true;

  delete from public.recipe_ingredients where true;
  get diagnostics v_lines = row_count;

  delete from public.recipes where true;
  get diagnostics v_recipes = row_count;

  return pg_catalog.jsonb_build_object(
    'recipes', v_recipes,
    'recipe_lines', v_lines,
    'plan_entries', v_plan,
    'cooked_meals', v_cooked,
    'grocery_lines', v_queue,
    'grocery_purchases', v_purchases,
    'to_fix_items', v_attention,
    'failed_imports', v_failed,
    'corrections', v_corrections,
    'pictures', v_pictures,
    'import_runs', v_runs
  );
end;
$$;

comment on function public.reset_household_data() is
  'Deletes the household''s recipes, their source data, ingredient lines, plan, cooked log, grocery lines and purchases, the grocery basket, To fix items, corrections, the import log, and the stock answers, in one transaction (#377, #378, #326, #376, #390). Admins only. Keeps members, devices, settings, preferences, and the ingredient catalog. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data() from public, anon, service_role;
grant execute on function public.reset_household_data() to authenticated;

-- ---------------------------------------------------------------------
-- 2. The v1 database calls
-- ---------------------------------------------------------------------

revoke execute on function public.grocery_sync_pull(text, integer)
  from public, anon, authenticated, service_role;
revoke execute on function public.grocery_sync_push(text, jsonb, uuid[])
  from public, anon, authenticated, service_role;

drop function public.grocery_sync_pull(text, integer);
drop function public.grocery_sync_push(text, jsonb, uuid[]);

-- ---------------------------------------------------------------------
-- 3. The mirror
-- ---------------------------------------------------------------------

drop table public.grocery_list_items;

-- ---------------------------------------------------------------------
-- 4. The v1 acknowledgement columns
-- ---------------------------------------------------------------------

drop index public.grocery_queue_pending_idx;

alter table public.grocery_queue
  drop constraint grocery_queue_device_needs_delivered_at,
  drop constraint grocery_queue_delivered_device_id_fkey,
  drop column delivered_device_id,
  drop column delivered_at;
