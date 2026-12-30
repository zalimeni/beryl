-- Drop the Retired recipe status (issue #524), and tag recipes in bulk
-- (issue #534).
--
-- 1. Recipes are only To try or Keep. Every retired recipe becomes To try.
--    It is not marked reviewed, and its updated_at does not move: nobody
--    edited it. The enum value 'retired' stays, unused, and a check
--    constraint refuses it. Removing the value needs a new type and a
--    rebuild of the view and the functions that name the old one.
-- 2. set_recipes_tag: add or remove one tag on many recipes in one call, for
--    the select mode of the list. It runs as the caller (security invoker),
--    so only admin and editor members change any row.

-- ---------------------------------------------------------------------
-- Status
-- ---------------------------------------------------------------------

-- recipes_set_updated_at would stamp every moved row with now(), so it is
-- off for this one statement. No other trigger on recipes fires on status.
alter table public.recipes disable trigger recipes_set_updated_at;

update public.recipes
set status = 'to_try'
where status = 'retired';

alter table public.recipes enable trigger recipes_set_updated_at;

alter table public.recipes
  add constraint recipes_status_not_retired check (status <> 'retired');

comment on type public.recipe_status is
  'Lifecycle of a recipe: not yet cooked (to_try) or kept in rotation (keep). The value retired is no longer used: recipes_status_not_retired refuses it.';

-- ---------------------------------------------------------------------
-- Function: set_recipes_tag
-- ---------------------------------------------------------------------

-- The caller cleans the tag with the editor's rules. The checks here are
-- those of the column (is_tag_set), so an unclean tag is refused. Stored
-- tags are all lowercase, so no two can differ only by case.
create function public.set_recipes_tag(
  recipe_ids uuid[],
  tag text,
  present boolean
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
  if present is null then
    raise exception 'present is required'
      using errcode = '22023';
  end if;
  if tag is null or not public.is_tag_set(array[tag]) then
    raise exception 'tag is not a valid tag'
      using errcode = '22023';
  end if;
  if recipe_ids is null
    or pg_catalog.array_ndims(recipe_ids) is distinct from 1
  then
    raise exception 'recipe_ids must be a non-empty list'
      using errcode = '22023';
  end if;
  -- The same cap as set_recipes_status.
  if pg_catalog.cardinality(recipe_ids) > 200 then
    raise exception 'recipe_ids may hold at most 200 ids'
      using errcode = '22023';
  end if;
  if pg_catalog.array_position(recipe_ids, null) is not null then
    raise exception 'recipe_ids must not contain null'
      using errcode = '22023';
  end if;

  -- All or nothing: one full recipe stops the whole call.
  if present and exists (
    select 1
    from public.recipes as rec
    where rec.id = any (recipe_ids)
      and not (tag = any (rec.tags))
      and pg_catalog.cardinality(rec.tags) >= 20
  ) then
    raise exception 'a recipe already has 20 tags'
      using errcode = '23514';
  end if;

  -- Only rows that change are written, so the others keep their updated_at.
  -- reviewed_at and courses are never written.
  update public.recipes as rec
  set tags = case
    when present then pg_catalog.array_append(rec.tags, tag)
    else pg_catalog.array_remove(rec.tags, tag)
  end
  where rec.id = any (recipe_ids)
    and (tag = any (rec.tags)) is distinct from present;

  get diagnostics changed = row_count;
  return changed;
end;
$$;

comment on function public.set_recipes_tag(uuid[], text, boolean) is
  'Adds (present true) or removes (present false) one tag on up to 200 recipes in one statement, keeping their other tags. Does not touch reviewed_at or courses. Refuses the whole call when adding would give a recipe more than 20 tags. Runs as the caller, so row-level security applies: ids that do not exist or that the caller cannot see are skipped. Returns the number of recipes changed.';

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

revoke execute on function public.set_recipes_tag(uuid[], text, boolean)
  from public, anon, service_role;
grant execute on function public.set_recipes_tag(uuid[], text, boolean)
  to authenticated;
