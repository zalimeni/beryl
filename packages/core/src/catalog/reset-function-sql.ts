// The reset function of #397, as migration text. It is appended to the
// starter tables migration by `renderStarterTablesSql`, so the migration is
// one file. The body is the latest definition of reset_household_data()
// (20261129130000_feedback_imports.sql) plus the optional catalog step.

export const RESET_FUNCTION_SQL = `
-- ---------------------------------------------------------------------
-- reset_household_data(p_reset_catalog): optional catalog reset
-- ---------------------------------------------------------------------

-- The signature gains a boolean, so the old function is dropped and the new
-- one made with the same grants. A call with no argument still works: the
-- parameter defaults to false, and then nothing about the catalog changes.
--
-- With p_reset_catalog true, in the same transaction, after the household
-- data is gone:
-- 1. Ingredients that are not on the starter list are deleted, with their
--    aliases, unless a preference points at them. Those stay, with their
--    own aliases, because deleting one would unlink a standing rule.
-- 2. Aliases that are not on the starter list are deleted from starter
--    ingredients. Aliases of a kept ingredient that clash with the starter
--    list (the same alias or a starter name) are deleted too.
-- 3. Starter ingredients that are missing are added, and the ones that are
--    there get the starter food group, shelf life, weights, and buy-as
--    kind back. Missing starter aliases are added, unless the alias is
--    already a name.
-- stock_lasts is set back to normal for every ingredient, as before.
drop function public.reset_household_data();

create function public.reset_household_data(p_reset_catalog boolean default false)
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
  v_result jsonb;
  v_removed integer;
  v_restored integer;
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

  -- The stock answers (#376). No count in the result.
  delete from public.pantry_checks where true;

  -- The grocery basket (#390). No count in the result either.
  delete from public.grocery_basket where true;

  -- The source data of imported recipes.
  delete from public.recipe_sources where true;

  delete from public.recipe_ingredients where true;
  get diagnostics v_lines = row_count;

  delete from public.recipes where true;
  get diagnostics v_recipes = row_count;

  -- How fast the household uses each ingredient is household data (#461).
  update public.canonical_ingredients
  set stock_lasts = 'normal'
  where stock_lasts <> 'normal';

  v_result := pg_catalog.jsonb_build_object(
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

  if not coalesce(p_reset_catalog, false) then
    return v_result;
  end if;

  -- 1. Household-added ingredients go, with their aliases (on delete
  -- cascade), unless a preference points at them. Every other table that
  -- points at an ingredient was emptied above.
  delete from public.canonical_ingredients as ci
  where not exists (select 1 from public.starter_catalog as s where s.name = ci.name)
    and not exists (
      select 1 from public.preferences as p where p.canonical_ingredient_id = ci.id
    );
  get diagnostics v_removed = row_count;

  -- 2. Aliases that are not on the starter list. A starter ingredient keeps
  -- only its starter aliases. A kept ingredient keeps its own aliases,
  -- except those that clash with the starter list.
  delete from public.ingredient_aliases as ia
  using public.canonical_ingredients as ci
  where ci.id = ia.canonical_ingredient_id
    and not exists (
      select 1 from public.starter_aliases as sa
      where sa.alias = ia.alias and sa.ingredient_name = ci.name
    )
    and (
      exists (select 1 from public.starter_catalog as s where s.name = ci.name)
      or exists (select 1 from public.starter_aliases as sa where sa.alias = ia.alias)
      or exists (select 1 from public.starter_catalog as s where s.name = ia.alias)
    );

  -- 3. Put the starter rows back.
  with added as (
    insert into public.canonical_ingredients
      (name, food_group, shelf_life_class, grams_per_unit, buy_as)
    select s.name, s.food_group, s.shelf_life_class, s.grams_per_unit, s.buy_as
    from public.starter_catalog as s
    where not exists (select 1 from public.canonical_ingredients as c where c.name = s.name)
    returning 1
  )
  select pg_catalog.count(*) into v_restored from added;

  update public.canonical_ingredients as ci
  set food_group = s.food_group,
      shelf_life_class = s.shelf_life_class,
      grams_per_unit = s.grams_per_unit,
      buy_as = s.buy_as
  from public.starter_catalog as s
  where s.name = ci.name
    and (ci.food_group, ci.shelf_life_class, ci.grams_per_unit, ci.buy_as)
      is distinct from (s.food_group, s.shelf_life_class, s.grams_per_unit, s.buy_as);

  insert into public.ingredient_aliases (canonical_ingredient_id, alias)
  select ci.id, sa.alias
  from public.starter_aliases as sa
  join public.canonical_ingredients as ci on ci.name = sa.ingredient_name
  where not exists (select 1 from public.canonical_ingredients as taken where taken.name = sa.alias)
  on conflict (alias) do nothing;

  return v_result || pg_catalog.jsonb_build_object(
    'catalog_removed', v_removed,
    'catalog_restored', v_restored
  );
end;
$$;

comment on function public.reset_household_data(boolean) is
  'Deletes the household''s recipes, their source data, ingredient lines, plan, cooked log, grocery lines and purchases, the grocery basket, To fix items, corrections, the import log, and the stock answers, and sets every ingredient''s stock_lasts back to normal, in one transaction (#377, #378, #326, #376, #390, #461). With p_reset_catalog true it also restores the starter ingredient catalog (#397): household-added ingredients and aliases go, except ingredients a preference points at. Admins only. Keeps members, devices, settings, and preferences. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data(boolean) from public, anon, service_role;
grant execute on function public.reset_household_data(boolean) to authenticated;
`;
