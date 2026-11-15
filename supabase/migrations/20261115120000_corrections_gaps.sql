-- Close two gaps in correction recording (issue #95).
--
-- 1. "Match to ingredient" and "New ingredient" used two calls: one to fix
--    the line, one to record the correction. A failure in the second left a
--    fix with no record. This migration adds one function for each, so the
--    fix and the record succeed or fail together:
--      match_ingredient_line()      for "Match to ingredient"
--      create_ingredient_for_line() for "New ingredient"
--    Both also say what happened to the wording ("Remember this wording"),
--    so the app can tell the person when it already points to another
--    ingredient (issue #69).
-- 2. Rewriting a line's text in the recipe editor left no record. The new
--    function save_recipe_recording_edits() records each rewritten line as
--    line_edited, then calls save_recipe(), all in one transaction.
--
-- Nothing here replaces an existing function, table, view, or policy.
-- parse_corrections stays append-only: no new update or delete right, no new
-- policy. The role fixture_export gets nothing. Every new function revokes
-- execute from public, as the house style does, so the export role cannot
-- run any of them. See docs/corrections.md.

-- ---------------------------------------------------------------------
-- correction_context_reasons: check the app's first reading
-- ---------------------------------------------------------------------

-- The app sends what it knows about the first reading as one object:
-- parsed (object), parser_version (text), and flag_reasons (array of text,
-- optional). This checks the shape and returns the reasons as text[]. It is
-- the same check fix_ingredient_line makes, in one place for the new
-- functions.
create function public.correction_context_reasons(correction jsonb)
returns text[]
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  reasons text[];
begin
  if correction is null or pg_catalog.jsonb_typeof(correction) <> 'object' then
    raise exception 'correction must be a json object' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(correction -> 'parsed') is distinct from 'object' then
    raise exception 'correction.parsed must be a json object' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(correction -> 'parser_version') is distinct from 'string' then
    raise exception 'correction.parser_version must be text' using errcode = '22023';
  end if;
  if correction ? 'flag_reasons' and (
       pg_catalog.jsonb_typeof(correction -> 'flag_reasons') <> 'array'
       or exists (
         select 1
         from pg_catalog.jsonb_array_elements(correction -> 'flag_reasons') as r(reason)
         where pg_catalog.jsonb_typeof(r.reason) <> 'string'
       )
     ) then
    raise exception 'correction.flag_reasons must be an array of text' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.array_agg(r.reason order by r.ordinal), '{}')
  into reasons
  from pg_catalog.jsonb_array_elements_text(
    coalesce(correction -> 'flag_reasons', '[]'::jsonb)
  ) with ordinality as r(reason, ordinal);
  return reasons;
end;
$$;

comment on function public.correction_context_reasons(jsonb) is
  'Checks a correction context object (parsed: object, parser_version: text, flag_reasons: optional array of text) and returns flag_reasons as text[]. Raises 22023 on a bad shape. Used by the correction functions.';

revoke execute on function public.correction_context_reasons(jsonb)
  from public, anon, service_role;
grant execute on function public.correction_context_reasons(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- match_ingredient_line
-- ---------------------------------------------------------------------

-- "Match to ingredient", in one transaction: point the line at the
-- ingredient, clear the flag, optionally remember the wording as an alias,
-- and record the correction. If any step fails, nothing changes.
--
-- The return value says what happened to the wording:
--   'none'    no wording was given, or it is the ingredient's own name
--   'added'   the wording is now an alias of this ingredient
--   'kept'    the wording was already an alias of this ingredient
--   'taken'   the wording is an alias of another ingredient, so it was left
--             alone (the line is still fixed)
--
-- kind is matched_ingredient or new_ingredient. create_ingredient_for_line
-- passes new_ingredient. The app passes matched_ingredient.
--
-- It is `security invoker`, so row-level security applies as for direct
-- writes. A line that does not exist, or that row-level security hides,
-- raises "ingredient line not found".
create function public.match_ingredient_line(
  line_id uuid,
  new_canonical_id uuid,
  add_alias text,
  kind public.correction_kind,
  correction jsonb
)
returns text
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  cleaned_alias text := nullif(pg_catalog.btrim(pg_catalog.lower(add_alias)), '');
  reasons text[];
  ingredient_name text;
  owner_id uuid;
  inserted_id uuid;
begin
  if kind is null or kind not in ('matched_ingredient', 'new_ingredient') then
    raise exception 'kind must be matched_ingredient or new_ingredient'
      using errcode = '22023';
  end if;
  if new_canonical_id is null then
    raise exception 'an ingredient is required' using errcode = '22023';
  end if;
  reasons := public.correction_context_reasons(correction);

  -- The fix. resolve_ingredient_line raises when the line is not visible,
  -- and the foreign key refuses an ingredient that does not exist. The
  -- alias is handled below, so this function can report what happened.
  perform public.resolve_ingredient_line(line_id, new_canonical_id, null);

  -- The record. It reads the line as it is now, so it comes after the fix.
  perform public.record_line_correction(
    line_id,
    kind,
    correction -> 'parsed',
    null,
    correction ->> 'parser_version',
    reasons
  );

  select ci.name into ingredient_name
  from public.canonical_ingredients as ci
  where ci.id = new_canonical_id;

  if cleaned_alias is null or cleaned_alias = ingredient_name then
    return 'none';
  end if;

  insert into public.ingredient_aliases (canonical_ingredient_id, alias)
  values (new_canonical_id, cleaned_alias)
  on conflict (alias) do nothing
  returning id into inserted_id;
  if inserted_id is not null then
    return 'added';
  end if;

  select ia.canonical_ingredient_id into owner_id
  from public.ingredient_aliases as ia
  where ia.alias = cleaned_alias;
  return case when owner_id = new_canonical_id then 'kept' else 'taken' end;
end;
$$;

comment on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb) is
  'Matches a line to a canonical ingredient in one transaction: sets the ingredient, clears needs_review, records a matched_ingredient or new_ingredient correction, and adds add_alias (trimmed, lowercase) as an alias unless it is blank, the ingredient''s own name, or already an alias. Returns none, added, kept, or taken (the alias belongs to another ingredient). Runs as the caller, so row-level security applies.';

revoke execute on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb)
  from public, anon, service_role;
grant execute on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------
-- create_ingredient_for_line
-- ---------------------------------------------------------------------

-- "New ingredient", in one transaction: find the ingredient by name or alias,
-- or create it, then match the line to it as match_ingredient_line does. The
-- record is new_ingredient when the ingredient was created, and
-- matched_ingredient when it already existed. If the line is not found, or
-- the record fails, the new ingredient is not kept either.
--
-- `ingredient` holds name (text, required), food_group, and
-- shelf_life_class (enum labels, optional: the table defaults apply). The
-- name is trimmed, spaces are collapsed, and it is lowercased.
--
-- Returns a JSON object: ingredient_id, name, created (boolean), and alias
-- (the result of match_ingredient_line).
create function public.create_ingredient_for_line(
  line_id uuid,
  ingredient jsonb,
  add_alias text,
  correction jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  wanted text;
  found_id uuid;
  found_name text;
  was_created boolean := false;
  alias_result text;
begin
  if ingredient is null or pg_catalog.jsonb_typeof(ingredient) <> 'object' then
    raise exception 'ingredient must be a json object' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(ingredient -> 'name') is distinct from 'string' then
    raise exception 'ingredient.name must be text' using errcode = '22023';
  end if;
  wanted := pg_catalog.lower(pg_catalog.btrim(
    pg_catalog.regexp_replace(ingredient ->> 'name', '\s+', ' ', 'g')
  ));
  if wanted = '' then
    raise exception 'ingredient.name must not be blank' using errcode = '22023';
  end if;
  if pg_catalog.char_length(wanted) > 100 then
    raise exception 'ingredient.name is too long' using errcode = '22023';
  end if;
  -- Check the shape before anything is written.
  perform public.correction_context_reasons(correction);

  select ci.id, ci.name into found_id, found_name
  from public.canonical_ingredients as ci
  where ci.name = wanted;

  if found_id is null then
    select ci.id, ci.name into found_id, found_name
    from public.ingredient_aliases as ia
    join public.canonical_ingredients as ci on ci.id = ia.canonical_ingredient_id
    where ia.alias = wanted;
  end if;

  if found_id is null then
    insert into public.canonical_ingredients (name, food_group, shelf_life_class)
    values (
      wanted,
      coalesce((ingredient ->> 'food_group')::public.food_group, 'other'),
      coalesce((ingredient ->> 'shelf_life_class')::public.shelf_life_class, 'long_life')
    )
    on conflict (name) do nothing
    returning id, name into found_id, found_name;

    if found_id is null then
      -- Someone added the same name a moment ago. Use theirs.
      select ci.id, ci.name into found_id, found_name
      from public.canonical_ingredients as ci
      where ci.name = wanted;
    else
      was_created := true;
    end if;
  end if;

  alias_result := public.match_ingredient_line(
    line_id,
    found_id,
    add_alias,
    case when was_created then 'new_ingredient' else 'matched_ingredient' end::public.correction_kind,
    correction
  );

  return pg_catalog.jsonb_build_object(
    'ingredient_id', found_id,
    'name', found_name,
    'created', was_created,
    'alias', alias_result
  );
end;
$$;

comment on function public.create_ingredient_for_line(uuid, jsonb, text, jsonb) is
  'Finds a canonical ingredient by name or alias, or creates it, then matches the line to it with match_ingredient_line, in one transaction. Records new_ingredient when it was created and matched_ingredient when it existed. Returns {ingredient_id, name, created, alias}. Runs as the caller, so row-level security applies.';

revoke execute on function public.create_ingredient_for_line(uuid, jsonb, text, jsonb)
  from public, anon, service_role;
grant execute on function public.create_ingredient_for_line(uuid, jsonb, text, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------
-- save_recipe_recording_edits
-- ---------------------------------------------------------------------

-- Saves a recipe with save_recipe() and records each line whose text the
-- person rewrote, as line_edited, in one transaction. save_recipe() itself is
-- unchanged and is called by name, so this follows whichever version of it
-- is current.
--
-- The records are made before the save, while the old lines still exist: a
-- record must name a line, and the insert trigger copies the old text and the
-- recipe's privacy switch from it. The save then deletes the old lines, which
-- sets recipe_ingredient_id to null on the records, as for every save. If the
-- save turns the privacy switch on or off, the trigger on recipes updates the
-- new records' exportable flag in the same transaction.
--
-- `edits` is an array of objects, one per rewritten line:
--   line_id        the old line's id
--   original_text  the old line's text, as the app read it
--   parsed, parser_version, flag_reasons   as for record_line_correction
-- An edit is skipped, with no error, when its line is gone, belongs to
-- another recipe, has other text now (another save came first), or when
-- the new ingredients still hold its text unchanged (so it was not
-- rewritten). The save goes ahead either way.
create function public.save_recipe_recording_edits(
  recipe jsonb,
  ingredients jsonb,
  edits jsonb
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  target_recipe uuid;
  edit jsonb;
  reasons text[];
begin
  if edits is null or pg_catalog.jsonb_typeof(edits) <> 'array' then
    raise exception 'edits must be a json array' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(edits) > 500 then
    raise exception 'too many edits' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(edits) > 0 then
    if recipe is null or pg_catalog.jsonb_typeof(recipe) <> 'object' then
      raise exception 'recipe must be a json object' using errcode = '22023';
    end if;
    if pg_catalog.jsonb_typeof(recipe -> 'id') is distinct from 'string' then
      raise exception 'edits need an existing recipe id' using errcode = '22023';
    end if;
    if ingredients is null or pg_catalog.jsonb_typeof(ingredients) <> 'array' then
      raise exception 'ingredients must be a json array' using errcode = '22023';
    end if;
    target_recipe := (recipe ->> 'id')::uuid;
  end if;

  for edit in select e.value from pg_catalog.jsonb_array_elements(edits) as e(value) loop
    if pg_catalog.jsonb_typeof(edit) <> 'object'
       or pg_catalog.jsonb_typeof(edit -> 'line_id') is distinct from 'string'
       or pg_catalog.jsonb_typeof(edit -> 'original_text') is distinct from 'string' then
      raise exception 'each edit needs line_id and original_text' using errcode = '22023';
    end if;
    reasons := public.correction_context_reasons(edit);

    if exists (
         select 1
         from public.recipe_ingredients as ri
         where ri.id = (edit ->> 'line_id')::uuid
           and ri.recipe_id = target_recipe
           and ri.original_text = edit ->> 'original_text'
       )
       and not exists (
         select 1
         from pg_catalog.jsonb_array_elements(ingredients) as i(line)
         where i.line ->> 'original_text' = edit ->> 'original_text'
       ) then
      perform public.record_line_correction(
        (edit ->> 'line_id')::uuid,
        'line_edited',
        edit -> 'parsed',
        null,
        edit ->> 'parser_version',
        reasons
      );
    end if;
  end loop;

  return public.save_recipe(recipe, ingredients);
end;
$$;

comment on function public.save_recipe_recording_edits(jsonb, jsonb, jsonb) is
  'Records a line_edited correction for each rewritten line in edits (skipping stale or unchanged ones), then calls save_recipe(recipe, ingredients), in one transaction. Returns the recipe id. Runs as the caller, so row-level security applies.';

revoke execute on function public.save_recipe_recording_edits(jsonb, jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe_recording_edits(jsonb, jsonb, jsonb)
  to authenticated;
