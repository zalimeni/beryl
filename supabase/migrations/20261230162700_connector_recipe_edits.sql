-- Let the connector change a recipe's details (issues #517 and #535).
--
-- connector_update_recipes() changes only the fields that each entry names,
-- in one transaction, and returns the old and new values so a person can ask
-- to have a change undone. It never touches ingredient lines, steps, or
-- reviewed_at.
--
-- It is security invoker: it runs as the caller, so row-level security
-- decides which recipes can be changed. It grants nothing that admins and
-- editors cannot already do to public.recipes. The connector's Edge Function
-- applies the editor's limits and tag rules before it calls this; the table's
-- own constraints still hold for a direct call.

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
    'active_minutes', 'unattended_minutes'
  ];
  change jsonb;
  old_row public.recipes;
  new_row public.recipes;
  given text[];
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
    new_row := pg_catalog.jsonb_populate_record(old_row, change - 'id');

    update public.recipes as r
    set title = new_row.title,
        notes = new_row.notes,
        tags = new_row.tags,
        courses = new_row.courses,
        status = new_row.status,
        servings = new_row.servings,
        active_minutes = new_row.active_minutes,
        unattended_minutes = new_row.unattended_minutes
    where r.id = old_row.id
    returning r.* into new_row;
    if not found then
      raise exception 'recipe not found'
        using errcode = 'P0002';
    end if;

    results := results || pg_catalog.jsonb_build_object(
      'id', old_row.id,
      'title', new_row.title,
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
  'For the connector (#517). Changes up to 50 recipes, all or none. Each entry has id and any of title, notes, tags, courses, status, servings, active_minutes, unattended_minutes; a null clears the field. Never changes ingredients, steps, or reviewed_at. Runs as the caller. Returns [{id, title, old, new}].';

revoke execute on function public.connector_update_recipes(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.connector_update_recipes(jsonb) to authenticated;
