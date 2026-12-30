-- Let the connector add a recipe and change its details (issues #517, #535).
--
-- 1. recipes.edited_at: when the connector last added or changed a recipe.
--    The connector never marks a recipe reviewed, so without it a re-import
--    or a re-share would replace its work without asking. Null for every
--    recipe that exists now.
-- 2. connector_create_recipe(): save_recipe() and edited_at, in one
--    transaction.
-- 3. connector_update_recipes(): changes only the fields that each entry
--    names, in one transaction, and returns the old and new values so a
--    person can ask to have a change undone. It never touches ingredient
--    lines, steps, or reviewed_at.
-- 4. recipe_is_edited() and import_run_state() count edited_at.
--
-- The two connector functions are security invoker: they run as the caller,
-- so row-level security decides what can be written. They grant nothing that
-- admins and editors cannot already do. The connector's Edge Function applies
-- the editor's limits and tag rules before it calls them; the table's own
-- constraints still hold for a direct call.

alter table public.recipes add column edited_at timestamptz;
comment on column public.recipes.edited_at is
  'When the connector last added this recipe or changed more than its status. Such a recipe counts as edited (see recipe_is_edited) while reviewed_at stays empty. Null otherwise.';

-- ---------------------------------------------------------------------
-- connector_create_recipe
-- ---------------------------------------------------------------------

-- save_recipe() with any id and review flag removed, so this only ever adds
-- a recipe that is not reviewed.
create function public.connector_create_recipe(recipe jsonb, ingredients jsonb)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  saved_id uuid;
begin
  saved_id := public.save_recipe((recipe - 'id') - 'reviewed', ingredients);
  update public.recipes as r
  set edited_at = pg_catalog.now()
  where r.id = saved_id;
  return saved_id;
end;
$$;
comment on function public.connector_create_recipe(jsonb, jsonb) is
  'For the connector (#535). Adds a recipe through save_recipe(), never reviewed and never over an existing one, and sets edited_at. Runs as the caller. Returns the new id.';
revoke execute on function public.connector_create_recipe(jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.connector_create_recipe(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- connector_update_recipes
-- ---------------------------------------------------------------------

create function public.connector_update_recipes(changes jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  fields constant text[] := array[
    'title', 'notes', 'tags', 'courses', 'status', 'servings',
    'active_minutes', 'unattended_minutes', 'remove_tag'
  ];
  change jsonb;
  old_row public.recipes;
  new_row public.recipes;
  given text[];
  dropped text;
  tag_removed boolean;
  results jsonb := '[]'::jsonb;
begin
  if changes is null or pg_catalog.jsonb_typeof(changes) <> 'array'
    or pg_catalog.jsonb_array_length(changes) not between 1 and 50 then
    raise exception 'changes must be a list of 1 to 50'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(changes) as e(item)
    where pg_catalog.jsonb_typeof(e.item) <> 'object'
      or e.item ->> 'id' is null
  ) then
    raise exception 'each change must be an object with an id'
      using errcode = '22023';
  end if;
  if (
    select pg_catalog.count(distinct (e.item ->> 'id')::uuid)
    from pg_catalog.jsonb_array_elements(changes) as e(item)
  ) <> pg_catalog.jsonb_array_length(changes) then
    raise exception 'each recipe may appear once'
      using errcode = '22023';
  end if;

  for change in
    select e.item from pg_catalog.jsonb_array_elements(changes) as e(item)
  loop
    select pg_catalog.array_agg(k.key) into given
    from pg_catalog.jsonb_object_keys(change) as k(key)
    where k.key <> 'id';
    if given is null or not given <@ fields then
      raise exception 'each change must name fields that can be changed'
        using errcode = '22023';
    end if;

    select r.* into old_row
    from public.recipes as r
    where r.id = (change ->> 'id')::uuid
    for update;
    -- Missing and hidden by row-level security look the same, on purpose.
    if not found then
      raise exception 'recipe not found'
        using errcode = 'P0002';
    end if;

    -- A key that is present replaces the value, and a null clears it. A key
    -- that is absent keeps the value.
    new_row := pg_catalog.jsonb_populate_record(old_row, (change - 'id') - 'remove_tag');

    -- remove_tag drops one tag and keeps the others. A recipe without it is
    -- not an error. The old and new tags are returned only when it was there.
    dropped := change ->> 'remove_tag';
    tag_removed := coalesce(dropped = any (new_row.tags), false);
    given := pg_catalog.array_remove(given, 'remove_tag');
    if tag_removed then
      new_row.tags := pg_catalog.array_remove(new_row.tags, dropped);
      given := given || 'tags'::text;
    end if;

    -- A change to anything but the status makes the recipe count as edited.
    if (new_row.title, new_row.notes, new_row.tags, new_row.courses,
        new_row.servings, new_row.active_minutes, new_row.unattended_minutes)
       is distinct from
       (old_row.title, old_row.notes, old_row.tags, old_row.courses,
        old_row.servings, old_row.active_minutes, old_row.unattended_minutes)
    then
      new_row.edited_at := pg_catalog.now();
    end if;

    update public.recipes as r
    set title = new_row.title,
        notes = new_row.notes,
        tags = new_row.tags,
        courses = new_row.courses,
        status = new_row.status,
        servings = new_row.servings,
        active_minutes = new_row.active_minutes,
        unattended_minutes = new_row.unattended_minutes,
        edited_at = new_row.edited_at
    where r.id = old_row.id
    returning r.* into new_row;
    if not found then
      raise exception 'recipe not found'
        using errcode = 'P0002';
    end if;

    results := results || pg_catalog.jsonb_build_object(
      'id', old_row.id,
      'title', new_row.title,
      'tag_removed', tag_removed,
      'old', (
        select pg_catalog.jsonb_object_agg(f.key, f.value)
        from pg_catalog.jsonb_each(pg_catalog.to_jsonb(old_row)) as f
        where f.key = any (given)
      ),
      'new', (
        select pg_catalog.jsonb_object_agg(f.key, f.value)
        from pg_catalog.jsonb_each(pg_catalog.to_jsonb(new_row)) as f
        where f.key = any (given)
      )
    );
  end loop;

  return results;
end;
$$;

comment on function public.connector_update_recipes(jsonb) is
  'For the connector (#517). Changes up to 50 recipes, all or none. Each entry has id and any of title, notes, tags, courses, status, servings, active_minutes, unattended_minutes; a null clears the field, and remove_tag drops one tag. Sets edited_at when anything but status changes. Never changes ingredients, steps, or reviewed_at. Runs as the caller. Returns [{id, title, tag_removed, old, new}].';

revoke execute on function public.connector_update_recipes(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.connector_update_recipes(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- The edited rule
-- ---------------------------------------------------------------------

-- From 20261129070000_share_replaces.sql, with edited_at added.
create or replace function public.recipe_is_edited(p_recipe_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(rec.reviewed_at > rec.created_at, false)
    or rec.edited_at is not null
    or exists (select 1 from public.parse_corrections as pc where pc.recipe_id = rec.id)
    or exists (
      select 1 from public.recipe_ingredients as ri
      where ri.recipe_id = rec.id and ri.fixed_at is not null
    )
  from public.recipes as rec
  where rec.id = p_recipe_id;
$$;
comment on function public.recipe_is_edited(uuid) is
  'Internal. True when a person has edited the recipe since it was imported: reviewed_at later than created_at, edited_at (a connector change), a parse correction, or a line with fixed_at. The same rule as isEdited() in the web app and import_run_state(). Null when the recipe does not exist.';
revoke execute on function public.recipe_is_edited(uuid)
  from public, anon, authenticated, service_role;

-- From 20261126070000_import_runs.sql, with edited_at added.
create or replace function public.import_run_state(p_run_id uuid)
returns table (recipe_id uuid, title text, state text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    rec.id,
    rec.title,
    case
      when l.last_run_id <> l.run_id then 'replaced_later'
      when rec.reviewed_at > rec.created_at
        or rec.edited_at is not null
        or exists (select 1 from public.parse_corrections as pc where pc.recipe_id = rec.id)
        or exists (
          select 1 from public.recipe_ingredients as ri
          where ri.recipe_id = rec.id and ri.fixed_at is not null
        ) then 'edited'
      else 'untouched'
    end
  from public.import_run_recipes as l
  join public.recipes as rec on rec.id = l.recipe_id
  where l.run_id = p_run_id and l.kind = 'created';
$$;
revoke execute on function public.import_run_state(uuid)
  from public, anon, authenticated, service_role;
