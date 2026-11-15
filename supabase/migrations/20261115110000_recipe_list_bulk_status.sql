-- The recipe list in one query, and bulk status changes.
--
-- 1. recipe_list: the columns the list shows, with a needs_review marker
--    for recipes that have a flagged ingredient line. The list used to make
--    a second query for that marker. security_invoker makes the view run
--    with the caller's rights, so row-level security on recipes and
--    recipe_ingredients still applies.
-- 2. set_recipes_status: set the status of many recipes in one call, for
--    the select mode of the list. It runs as the caller (security invoker),
--    so only admin and editor members change any row.

-- ---------------------------------------------------------------------
-- View: recipe_list
-- ---------------------------------------------------------------------

create view public.recipe_list
with (security_invoker = true) as
  select
    rec.id,
    rec.title,
    rec.status,
    rec.role,
    rec.rating,
    rec.active_minutes,
    rec.unattended_minutes,
    rec.reviewed_at,
    rec.updated_at,
    exists (
      select 1
      from public.recipe_ingredients as ri
      where ri.recipe_id = rec.id and ri.needs_review
    ) as needs_review
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when any ingredient line of the recipe has needs_review set.';

-- ---------------------------------------------------------------------
-- Function: set_recipes_status
-- ---------------------------------------------------------------------

create function public.set_recipes_status(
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

  -- A person chose the status from the list, so this counts as a review.
  update public.recipes as rec
  set status = new_status,
      reviewed_at = pg_catalog.now()
  where rec.id = any (recipe_ids);

  get diagnostics changed = row_count;
  return changed;
end;
$$;

comment on function public.set_recipes_status(uuid[], public.recipe_status) is
  'Sets the status of up to 200 recipes in one statement and marks them reviewed. Runs as the caller, so row-level security applies: ids that do not exist or that the caller cannot see are skipped. Returns the number of recipes changed.';

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

-- Explicit grants, as in the earlier migrations. anon gets nothing.
revoke all on table public.recipe_list from anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;

revoke execute on function public.set_recipes_status(uuid[], public.recipe_status)
  from public, anon, service_role;
grant execute on function public.set_recipes_status(uuid[], public.recipe_status)
  to authenticated;
