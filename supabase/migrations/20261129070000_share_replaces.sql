-- Send to Beryl replaces untouched duplicates (issue #359, part of #334).
--
-- Owner rules of 22 Nov: sharing a page that is already saved replaces the
-- saved recipe when nobody has edited it, so import fixes reach recipes
-- imported earlier. An edited recipe is kept, and a To fix item "Imported
-- again; replace?" lets a person choose Replace or Keep mine.
--
-- The recipes Edge Function runs with the secret key (service_role), which
-- has no table rights, so it cannot use the web replace path of PR #356.
-- Everything here is a security definer function that checks the device
-- first, as the other recipes_* functions do.
--
-- What changes:
--
-- - attention_kind gains import_again, the kind of the new To fix item.
-- - recipe_is_edited(): the one SQL definition of "edited", the rule of
--   isEdited() in apps/web/lib/recipes/import/replace.ts and of
--   import_run_state() (20261126070000_import_runs.sql): a later editor
--   save (reviewed_at later than created_at), a correction, or a fixed
--   line. Internal: no API role may run it.
-- - recipes_begin() also says whether the saved recipe it found is edited.
-- - recipes_ask_replace(): files the To fix item for an edited recipe.
-- - recipes_replace_recipe(): replaces an untouched recipe in place, with
--   the keep rules of mergeForReplace(), stores the source again, and logs
--   the replace in the import log when the log rules allow.
--
-- No existing function body is edited except recipes_begin(), which is
-- redefined with the same signature and grants.

-- ---------------------------------------------------------------------
-- The To fix kind
-- ---------------------------------------------------------------------

-- A new enum value cannot be used in the transaction that adds it. Nothing
-- in this file uses it as a literal: the functions below read it at run time.
alter type public.attention_kind add value if not exists 'import_again';

-- ---------------------------------------------------------------------
-- recipe_is_edited (internal)
-- ---------------------------------------------------------------------

create function public.recipe_is_edited(p_recipe_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(rec.reviewed_at > rec.created_at, false)
    or exists (select 1 from public.parse_corrections as pc where pc.recipe_id = rec.id)
    or exists (
      select 1 from public.recipe_ingredients as ri
      where ri.recipe_id = rec.id and ri.fixed_at is not null
    )
  from public.recipes as rec
  where rec.id = p_recipe_id;
$$;
comment on function public.recipe_is_edited(uuid) is
  'Internal. True when a person has edited the recipe since it was imported: reviewed_at later than created_at, a parse correction, or a line with fixed_at. The same rule as isEdited() in the web app and import_run_state(). Null when the recipe does not exist.';
revoke execute on function public.recipe_is_edited(uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- recipes_ask_replace (internal)
-- ---------------------------------------------------------------------

-- Files the "Imported again; replace?" item. One open item per recipe is
-- enough. Called by the two functions below, after the device check.
create function public.recipes_file_replace_item(p_recipe_id uuid, p_url text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  found_title text;
begin
  select rec.title into found_title from public.recipes as rec where rec.id = p_recipe_id;
  if not found then
    return false;
  end if;

  if exists (
    select 1
    from public.attention_items as ai
    where ai.kind = 'import_again'
      and ai.resolved_at is null
      and ai.recipe_id = p_recipe_id
  ) then
    return false;
  end if;

  insert into public.attention_items (kind, summary, detail, recipe_id, created_by)
  values (
    'import_again',
    pg_catalog.left(found_title, 100)
      || ' was shared again, and you have changed it here. Replace it with the new copy, or keep yours.',
    pg_catalog.jsonb_build_object('url', p_url, 'reason', 'imported-again', 'source', 'share'),
    p_recipe_id,
    null
  );
  return true;
end;
$$;
comment on function public.recipes_file_replace_item(uuid, text) is
  'Internal. Adds an open import_again To fix item for the recipe unless one is open already. Returns whether it added one.';
revoke execute on function public.recipes_file_replace_item(uuid, text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- recipes_begin: also report whether the saved recipe is edited
-- ---------------------------------------------------------------------

-- The body of 20261125185310_rename_to_recipes.sql, with one more key in
-- the answer: existing.edited. Signature, errors, limit, and grants are
-- unchanged. The share then knows, before it fetches a page, whether a
-- replace can happen at all.
create or replace function public.recipes_begin(device_token_hash text, source_urls text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  used integer;
  found jsonb;
begin
  insert into public.recipes_rate_limits as r (device_id, window_start, request_count)
  values (device, pg_catalog.now(), 1)
  on conflict (device_id) do update
  set window_start = case
        when r.window_start <= pg_catalog.now() - interval '1 hour' then pg_catalog.now()
        else r.window_start
      end,
      request_count = case
        when r.window_start <= pg_catalog.now() - interval '1 hour' then 1
        else r.request_count + 1
      end
  returning r.request_count into used;

  if used > 30 then
    raise exception 'too many requests from this device' using errcode = '53400';
  end if;

  update public.grocery_devices
  set last_used_at = pg_catalog.now()
  where id = device;

  if source_urls is not null and pg_catalog.cardinality(source_urls) > 8 then
    raise exception 'too many source links' using errcode = '22023';
  end if;

  select pg_catalog.jsonb_build_object(
    'id', rec.id,
    'title', rec.title,
    'edited', coalesce(public.recipe_is_edited(rec.id), true)
  )
  into found
  from public.recipes as rec
  where rec.source_url = any (coalesce(source_urls, '{}'))
  order by rec.updated_at desc, rec.id
  limit 1;

  return pg_catalog.jsonb_build_object('existing', found);
end;
$$;
comment on function public.recipes_begin(text, text[]) is
  'For the recipes Edge Function, before it fetches anything. Checks the device (see recipes_device), counts the request against the limit of 30 per device per hour, records last_used_at, and returns {existing: {id, title, edited} | null}: a saved recipe whose source_url is one of source_urls (at most 8), and whether it is edited (see recipe_is_edited). Raises SQLSTATE 28000, BR403, or 53400 (over the limit).';

revoke execute on function public.recipes_begin(text, text[])
  from public, anon, authenticated;
grant execute on function public.recipes_begin(text, text[]) to service_role;

-- ---------------------------------------------------------------------
-- recipes_ask_replace
-- ---------------------------------------------------------------------

-- The share found a saved recipe that has been edited. Nothing is replaced.
-- The To fix item carries the address, so Replace can read the page again
-- on the server.
create function public.recipes_ask_replace(
  device_token_hash text,
  recipe_id uuid,
  source_urls text[]
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  rec public.recipes;
  recorded boolean := false;
begin
  if recipe_id is null or source_urls is null
     or pg_catalog.cardinality(source_urls) not between 1 and 8 then
    raise exception 'replace request is outside the limits' using errcode = '22023';
  end if;

  update public.grocery_devices as d
  set last_used_at = pg_catalog.now()
  where d.id = device;

  -- The recipe must be saved with one of the addresses the share matched.
  -- The item keeps the saved address, never one the caller sent.
  select r.* into rec
  from public.recipes as r
  where r.id = recipes_ask_replace.recipe_id
    and r.source_url = any (recipes_ask_replace.source_urls);
  if not found then
    raise exception 'recipe not found' using errcode = 'P0002';
  end if;

  -- Only an edited recipe is asked about.
  if coalesce(public.recipe_is_edited(rec.id), false) then
    recorded := public.recipes_file_replace_item(rec.id, rec.source_url);
  end if;
  return pg_catalog.jsonb_build_object('recorded', recorded);
end;
$$;
comment on function public.recipes_ask_replace(text, uuid, text[]) is
  'For the recipes Edge Function, when a shared page is already saved and the recipe is edited. Checks the device (see recipes_device); the recipe must have one of source_urls (1 to 8) as its address. Adds an open import_again To fix item for the recipe with detail {url: the saved address, reason, source: "share"}, unless one is open already or the recipe is not edited. Returns {recorded}. Raises SQLSTATE 28000, BR403, 22023 (outside the limits), or P0002 (no such recipe with that address).';
revoke execute on function public.recipes_ask_replace(text, uuid, text[])
  from public, anon, authenticated;
grant execute on function public.recipes_ask_replace(text, uuid, text[]) to service_role;

-- ---------------------------------------------------------------------
-- recipes_replace_recipe
-- ---------------------------------------------------------------------

-- The share read the page of a saved recipe that was not edited when the
-- share began. This checks again under a row lock (a person may have saved
-- in the meantime): an edited recipe is asked about, not replaced.
--
-- A replace takes the title, source name and address, servings, active time,
-- method, and ingredient lines from the page. It keeps the id, notes,
-- status, role, unattended time, tags, courses, privacy switch, and
-- picture: the keep rules of mergeForReplace() in the web app. Only six
-- recipe keys are read, as in recipes_save_recipe(), and the limits repeat
-- the editor's.
--
-- It goes through save_recipe() with the same id and reviewed off, so
-- reviewed_at does not move and no correction is recorded (the web replace
-- does the same). When the values and lines equal what is stored, nothing is
-- written, so updated_at does not move.
--
-- The source of the recipe is stored again (kind shared), as the web does
-- after a replace. The replace is logged in the import log as a run of its
-- own, kind replaced, when the log rules of record_import_batch() allow: the
-- recipe has a creating row, and the run it moves last_run_id on. A recipe
-- from before the log has none, and nothing is logged.
create function public.recipes_replace_recipe(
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
  'For the recipes Edge Function, when a shared page is already saved. Checks the device (see recipes_device), locks the recipe (which must have one of source_urls, at most 8, as its address), and re-checks recipe_is_edited: an edited recipe gets an import_again To fix item and result asked. Otherwise replaces it through save_recipe() with the same id and reviewed off, from the keys title, source_name, source_url, servings, active_minutes, and steps only, and the given ingredient rows (at most 300), keeping notes, unattended time, status, role, tags, courses, the privacy switch, and the picture. When nothing differs, writes nothing (result unchanged). Stores source_content (1 to 100000 characters) as the recipe''s shared source when given. Logs a written replace as a shared import run, kind replaced, when the recipe has a creating row. Returns {id, title, result: replaced | unchanged | asked}. Raises SQLSTATE 28000, BR403, 22023 (outside the limits), or P0002 (no such recipe with that address).';
revoke execute on function public.recipes_replace_recipe(text, uuid, text[], jsonb, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.recipes_replace_recipe(text, uuid, text[], jsonb, jsonb, text, text)
  to service_role;
