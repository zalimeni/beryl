-- A share that replaces an untouched recipe with no picture asks for one
-- (issue #432, item 2).
--
-- The recipes Edge Function runs as service_role, which has no storage
-- rights, so it cannot store a picture. Instead of giving it any, the share
-- replace records that a picture is wanted: recipes.picture_wanted_at. The
-- web app fetches the picture from the source page the next time an editor
-- or admin opens the recipe, with the existing Replace picture path
-- (onlyIfNone), tries once, and clears the flag.
--
-- What changes:
--
-- - recipes.picture_wanted_at, a nullable timestamp. Editors and admins
--   already hold update on every column of recipes through the table grant
--   and the recipes_update_admin_editor policy, so they clear it with a
--   plain update. anon has no right on the table. No new grant is needed.
-- - recipes_replace_recipe() sets it when the recipe is untouched and has
--   no picture (result replaced; an unchanged recipe writes nothing).
--   Redefined with the same signature, owner, search_path, and grants;
--   only the flag step is new.

alter table public.recipes
  add column picture_wanted_at timestamptz;
comment on column public.recipes.picture_wanted_at is
  'Set when a share replaced the recipe and it has no picture: the web app should fetch one from the source page when an editor opens the recipe. Cleared after the one attempt, or when a picture exists. Null otherwise.';

create or replace function public.recipes_replace_recipe(
  device_token_hash text,
  recipe_id uuid,
  source_urls text[],
  recipe jsonb,
  ingredients jsonb,
  source_url text default null,
  source_content text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  issuer uuid;
  fields record;
  rec public.recipes;
  changed boolean;
  new_run uuid;
begin
  if recipe_id is null or source_urls is null
     or pg_catalog.cardinality(source_urls) not between 1 and 8 then
    raise exception 'replace request is outside the limits' using errcode = '22023';
  end if;
  if recipe is null or pg_catalog.jsonb_typeof(recipe) <> 'object' then
    raise exception 'recipe must be a json object' using errcode = '22023';
  end if;
  if ingredients is null or pg_catalog.jsonb_typeof(ingredients) <> 'array'
     or pg_catalog.jsonb_array_length(ingredients) > 300 then
    raise exception 'ingredients must be a json array of at most 300 lines'
      using errcode = '22023';
  end if;

  select r.* into fields
  from pg_catalog.jsonb_to_record(recipe) as r(
    title text,
    source_name text,
    source_url text,
    servings integer,
    active_minutes integer,
    steps text[]
  );

  if fields.title is null or fields.title !~ '\S' or pg_catalog.char_length(fields.title) > 200
     or pg_catalog.char_length(fields.source_name) > 200
     or pg_catalog.char_length(fields.source_url) > 2000
     or (fields.source_url is not null and fields.source_url !~* '^https?://')
     or fields.servings not between 1 and 1000
     or fields.active_minutes not between 0 and 10080
     or pg_catalog.cardinality(fields.steps) > 1000
     or pg_catalog.char_length(pg_catalog.array_to_string(fields.steps, '')) > 20000
     or (recipes_replace_recipe.source_url is not null
       and (pg_catalog.char_length(recipes_replace_recipe.source_url) > 2000
         or recipes_replace_recipe.source_url !~* '^https?://'))
     or (recipes_replace_recipe.source_content is not null
       and pg_catalog.char_length(recipes_replace_recipe.source_content) not between 1 and 100000)
  then
    raise exception 'recipe is outside the limits' using errcode = '22023';
  end if;

  update public.grocery_devices as d
  set last_used_at = pg_catalog.now()
  where d.id = device;
  select d.created_by into issuer from public.grocery_devices as d where d.id = device;

  -- Lock the recipe, so two shares of one page take turns and a replace
  -- cannot overlap a person's save. It must be saved with one of the
  -- addresses the share matched.
  select r.* into rec
  from public.recipes as r
  where r.id = recipes_replace_recipe.recipe_id
    and r.source_url = any (recipes_replace_recipe.source_urls)
  for update;
  if not found then
    raise exception 'recipe not found' using errcode = 'P0002';
  end if;

  -- Edited since the share began: ask, never replace.
  if coalesce(public.recipe_is_edited(rec.id), true) then
    perform public.recipes_file_replace_item(rec.id, rec.source_url);
    return pg_catalog.jsonb_build_object('id', rec.id, 'title', rec.title, 'result', 'asked');
  end if;

  -- Would saving change anything? An untouched recipe has no fixed line, so
  -- the lines can be compared as read. A line's buy-as override is not part
  -- of the page, so it is not compared (a new line keeps the old one).
  with new_lines as (
    select
      coalesce(i."position", (i.ordinal - 1)::integer) as "position",
      i.section, i.original_text, i.quantity, i.quantity_max, i.unit,
      i.canonical_ingredient_id, i.note,
      coalesce(i.needs_review, false) as needs_review,
      nullif(pg_catalog.btrim(pg_catalog.lower(
        pg_catalog.regexp_replace(i.item, '\s+', ' ', 'g'))), '') as item,
      coalesce(i.flag_only_unmatched, false) as flag_only_unmatched
    from rows from (
      pg_catalog.jsonb_to_recordset(ingredients) as (
        "position" integer, section text, original_text text, quantity numeric,
        quantity_max numeric, unit text, canonical_ingredient_id uuid, note text,
        needs_review boolean, item text, flag_only_unmatched boolean
      )
    ) with ordinality as i(
      "position", section, original_text, quantity, quantity_max, unit,
      canonical_ingredient_id, note, needs_review, item, flag_only_unmatched, ordinal
    )
  ),
  old_lines as (
    select
      ri."position", ri.section, ri.original_text, ri.quantity, ri.quantity_max,
      ri.unit, ri.canonical_ingredient_id, ri.note, ri.needs_review, ri.item,
      ri.flag_only_unmatched
    from public.recipe_ingredients as ri
    where ri.recipe_id = rec.id
  )
  select
    rec.title is distinct from fields.title
    or rec.source_name is distinct from fields.source_name
    or rec.source_url is distinct from fields.source_url
    or rec.servings is distinct from fields.servings
    or rec.active_minutes is distinct from fields.active_minutes
    or rec.steps is distinct from coalesce(fields.steps, rec.steps)
    or exists (select * from new_lines except all select * from old_lines)
    or exists (select * from old_lines except all select * from new_lines)
  into changed;

  if changed then
    perform public.save_recipe(
      pg_catalog.jsonb_build_object(
        'id', rec.id,
        'title', fields.title,
        'source_name', fields.source_name,
        'source_url', fields.source_url,
        'servings', fields.servings,
        'active_minutes', fields.active_minutes,
        'steps', pg_catalog.to_jsonb(coalesce(fields.steps, rec.steps)),
        -- Kept: notes and unattended time are written by save_recipe even
        -- when absent, so they are sent as they are. Status, role, tags,
        -- courses, and the privacy switch are absent, which keeps them.
        'notes', rec.notes,
        'unattended_minutes', rec.unattended_minutes,
        'reviewed', false
      ),
      ingredients
    );
  end if;

  -- The source of the page this recipe now holds.
  if recipes_replace_recipe.source_content is not null then
    insert into public.recipe_sources as s (recipe_id, source_kind, source_url, content)
    values (
      rec.id,
      'shared',
      recipes_replace_recipe.source_url,
      recipes_replace_recipe.source_content
    )
    on conflict on constraint recipe_sources_pkey do update
    set source_kind = excluded.source_kind,
        source_url = excluded.source_url,
        content = excluded.content,
        captured_at = pg_catalog.now();
  end if;

  -- A replace that wrote something, of a recipe with no picture: record that one is wanted from the
  -- source page. The web app fetches it when an editor opens the recipe
  -- (this function has no storage rights). Set once; the app clears it.
  if changed and rec.image_path is null and rec.picture_wanted_at is null then
    update public.recipes as r
    set picture_wanted_at = pg_catalog.now()
    where r.id = rec.id;
  end if;

  -- The import log: a replace that wrote something, of a recipe that has a
  -- creating row, as a run of its own. The creating row moves to this run,
  -- which is how undo sees "replaced since".
  if changed and exists (
    select 1 from public.import_run_recipes as l
    where l.recipe_id = rec.id and l.kind = 'created'
  ) then
    insert into public.import_runs (source, label, created_by)
    values (
      'shared',
      pg_catalog.left((pg_catalog.regexp_match(fields.source_url, '^https?://([^/?#]+)'))[1], 100),
      issuer
    )
    returning id into new_run;

    insert into public.import_run_recipes (run_id, recipe_id, kind, last_run_id)
    values (new_run, rec.id, 'replaced', new_run);

    update public.import_run_recipes as l
    set last_run_id = new_run
    where l.recipe_id = rec.id and l.kind = 'created';
  end if;

  return pg_catalog.jsonb_build_object(
    'id', rec.id,
    'title', fields.title,
    'result', case when changed then 'replaced' else 'unchanged' end
  );
end;
$$;
comment on function public.recipes_replace_recipe(text, uuid, text[], jsonb, jsonb, text, text) is
  'For the recipes Edge Function, when a shared page is already saved. Checks the device (see recipes_device), locks the recipe (which must have one of source_urls, at most 8, as its address), and re-checks recipe_is_edited: an edited recipe gets an import_again To fix item and result asked. Otherwise replaces it through save_recipe() with the same id and reviewed off, from the keys title, source_name, source_url, servings, active_minutes, and steps only, and the given ingredient rows (at most 300), keeping notes, unattended time, status, role, tags, courses, the privacy switch, and the picture. When a replace writes something and the recipe has no picture, sets picture_wanted_at (if not set) so the web app fetches one from the source page. When nothing differs, writes nothing (result unchanged). Stores source_content (1 to 100000 characters) as the recipe''s shared source when given. Logs a written replace as a shared import run, kind replaced, when the recipe has a creating row. Returns {id, title, result: replaced | unchanged | asked}. Raises SQLSTATE 28000, BR403, 22023 (outside the limits), or P0002 (no such recipe with that address).';
revoke execute on function public.recipes_replace_recipe(text, uuid, text[], jsonb, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.recipes_replace_recipe(text, uuid, text[], jsonb, jsonb, text, text)
  to service_role;
