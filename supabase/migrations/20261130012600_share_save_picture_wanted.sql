-- A recipe first saved by a share asks for its picture (issue #500).
--
-- PR #495 (issue #432) added recipes.picture_wanted_at and sets it when a
-- share replaces an untouched recipe. A recipe saved by a share for the
-- first time got no flag, so it never got a picture. The recipes Edge
-- Function carries no picture and has no storage rights, so the save
-- sets the flag on a new recipe with no image_path, and the web app
-- fetches the picture when an editor opens the recipe.
--
-- recipes_save_recipe() is redefined with the same signature, owner,
-- search_path, limits, and grants; only the flag step is new. A recipe
-- that is already saved (same source_url) returns early and is not
-- flagged.

-- Only six recipe keys are read. Status is always To try and the recipe is
-- never marked reviewed, whatever the input says. The limits repeat the
-- recipe editor's, so a bug in the function cannot store more.
create or replace function public.recipes_save_recipe(
  device_token_hash text,
  recipe jsonb,
  ingredients jsonb,
  partial boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  fields record;
  found_id uuid;
  found_title text;
  saved_id uuid;
begin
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
     or pg_catalog.char_length(pg_catalog.array_to_string(fields.steps, '')) > 20000 then
    raise exception 'recipe is outside the limits' using errcode = '22023';
  end if;

  -- A recipe with the same source link is already saved: keep it.
  if fields.source_url is not null then
    select rec.id, rec.title into found_id, found_title
    from public.recipes as rec
    where rec.source_url = fields.source_url
    order by rec.updated_at desc, rec.id
    limit 1;
    if found_id is not null then
      return pg_catalog.jsonb_build_object('id', found_id, 'title', found_title, 'already', true);
    end if;
  end if;

  -- The same save path as every other import. save_recipe runs as the
  -- caller, which here is this function's owner.
  saved_id := public.save_recipe(
    pg_catalog.jsonb_build_object(
      'title', fields.title,
      'source_name', fields.source_name,
      'source_url', fields.source_url,
      'servings', fields.servings,
      'active_minutes', fields.active_minutes,
      'steps', pg_catalog.to_jsonb(coalesce(fields.steps, '{}'::text[])),
      'status', 'to_try',
      'reviewed', false
    ),
    ingredients
  );

  -- A new recipe has no picture, and this function cannot store one (the
  -- Edge Function has no storage rights). Ask the web app for one, as the
  -- share replace does (issue #500, see recipes_replace_recipe()).
  update public.recipes
  set picture_wanted_at = pg_catalog.now()
  where id = saved_id
    and image_path is null;

  -- The same flag as the URL import for a page that showed only a preview.
  if coalesce(partial, false) then
    insert into public.attention_items (kind, summary, detail, recipe_id, created_by)
    values (
      'recipe_incomplete',
      'Recipe may be incomplete: the site shows only a preview.',
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'reason', 'preview-only',
        'url', fields.source_url
      )),
      saved_id,
      null
    );
  end if;

  update public.grocery_devices
  set last_used_at = pg_catalog.now()
  where id = device;

  return pg_catalog.jsonb_build_object('id', saved_id, 'title', fields.title, 'already', false);
end;
$$;
comment on function public.recipes_save_recipe(text, jsonb, jsonb, boolean) is
  'For the recipes Edge Function. Checks the device (see recipes_device). When a recipe with the same source_url is saved, returns it with already true and changes nothing. Otherwise saves a new recipe through save_recipe() from the keys title, source_name, source_url, servings, active_minutes, and steps only, as To try and not reviewed, with the given ingredient rows (at most 300), asks for a picture (sets picture_wanted_at) when the new recipe has none, and adds a recipe_incomplete To fix item when partial is true. Returns {id, title, already}. Raises SQLSTATE 28000, BR403, or 22023 (outside the limits).';

revoke execute on function public.recipes_save_recipe(text, jsonb, jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.recipes_save_recipe(text, jsonb, jsonb, boolean)
  to service_role;
