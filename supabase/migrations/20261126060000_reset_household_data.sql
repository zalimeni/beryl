-- reset_household_data(): wipe the household's data for a clean start
-- (issue #377).
--
-- The owner wants a "Reset data" button that clears recipes, ingredient
-- lines, groceries, plans, and related data while testing real imports.
-- This function is the database step. See docs/reset.md for the list of
-- what it deletes and what it keeps, and why.
--
-- Who: admins only. The check comes first. A caller who is not signed in,
-- is not a member, or is an editor gets 42501 and nothing changes.
--
-- Deleted, in this order (children before parents, so the result does not
-- depend on cascades):
--   parse_corrections, grocery_purchases, grocery_queue_recipes,
--   grocery_queue, grocery_list_items, cooked_meals, plan_entries,
--   attention_items, recipe_ingredients, recipes.
--
-- Kept: members, grocery_devices, household_settings, preferences,
-- preference_notes, canonical_ingredients, ingredient_aliases, and
-- recipes_rate_limits. The function never touches auth.users or storage.
-- Picture files live in Storage, and deleting storage.objects rows by SQL
-- leaves the bytes behind, so the app removes them through the Storage
-- API after this function succeeds.
--
-- The ingredient catalog is not reset here. The starter list ships as
-- three one-off migrations, so there is no list in the database to restore
-- from. See docs/reset.md.
--
-- One call is one transaction: a failure part way changes nothing.
--
-- Every delete is "where true": today there is one household. Before
-- multi-tenancy (#283), scope each delete by household.
--
-- Output: { "recipes": n, "recipe_lines": n, "plan_entries": n,
--           "cooked_meals": n, "grocery_lines": n, "grocery_purchases": n,
--           "grocery_mirror_items": n, "to_fix_items": n,
--           "failed_imports": n, "corrections": n, "pictures": n }
-- "failed_imports" counts the to_fix_items that were import_failed, and
-- "pictures" counts the recipes that had a picture.

create function public.reset_household_data()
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
  v_mirror integer;
  v_attention integer;
  v_failed integer;
  v_corrections integer;
  v_pictures integer;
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

  delete from public.grocery_list_items where true;
  get diagnostics v_mirror = row_count;

  delete from public.cooked_meals where true;
  get diagnostics v_cooked = row_count;

  -- Extras point at their main with on delete cascade; one statement
  -- removes every row, so the order inside the table does not matter.
  delete from public.plan_entries where true;
  get diagnostics v_plan = row_count;

  delete from public.attention_items where true;
  get diagnostics v_attention = row_count;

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
    'grocery_mirror_items', v_mirror,
    'to_fix_items', v_attention,
    'failed_imports', v_failed,
    'corrections', v_corrections,
    'pictures', v_pictures
  );
end;
$$;

comment on function public.reset_household_data() is
  'Deletes the household''s recipes, ingredient lines, plan, cooked log, grocery lines and purchases, To fix items, and corrections, in one transaction (#377). Admins only. Keeps members, devices, settings, preferences, and the ingredient catalog. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data() from public, anon, service_role;
grant execute on function public.reset_household_data() to authenticated;
