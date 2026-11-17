-- A status change is not a review.
--
-- set_recipes_status used to stamp reviewed_at on every recipe it changed.
-- Review state is independent of status (To try, Keep, Retired): a status
-- change, single or bulk, never sets or clears reviewed_at. Only a save in
-- the editor (save_recipe with reviewed true) marks a recipe reviewed.
-- Same signature, security mode, and grants as before.

create or replace function public.set_recipes_status(
  recipe_ids uuid[],
  new_status public.recipe_status
)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  changed integer;
begin
  if new_status is null then
    raise exception 'new_status is required'
      using errcode = '22023';
  end if;
  if recipe_ids is null
    or pg_catalog.array_ndims(recipe_ids) is distinct from 1
  then
    raise exception 'recipe_ids must be a non-empty list'
      using errcode = '22023';
  end if;
  -- The list shows at most 200 recipes, so a larger batch is a mistake.
  if pg_catalog.cardinality(recipe_ids) > 200 then
    raise exception 'recipe_ids may hold at most 200 ids'
      using errcode = '22023';
  end if;
  if pg_catalog.array_position(recipe_ids, null) is not null then
    raise exception 'recipe_ids must not contain null'
      using errcode = '22023';
  end if;

  update public.recipes as rec
  set status = new_status
  where rec.id = any (recipe_ids);

  get diagnostics changed = row_count;
  return changed;
end;
$$;

comment on function public.set_recipes_status(uuid[], public.recipe_status) is
  'Sets the status of up to 200 recipes in one statement. Does not touch reviewed_at: a status change is not a review. Runs as the caller, so row-level security applies: ids that do not exist or that the caller cannot see are skipped. Returns the number of recipes changed.';

revoke execute on function public.set_recipes_status(uuid[], public.recipe_status)
  from public, anon, service_role;
grant execute on function public.set_recipes_status(uuid[], public.recipe_status)
  to authenticated;
