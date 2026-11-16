-- Apply a match to every line with the same wording (issue #128).
--
-- "Match to ingredient" and "New ingredient" fixed one line. The same
-- wording in other recipes stayed unmatched and flagged, so a wording in
-- forty imported recipes needed forty fixes. This migration:
--
-- 1. Adds two columns to recipe_ingredients, both filled by the app from
--    its parse of the line:
--      item                 the item the parser read, lowercase, spaces
--                           collapsed; null when none
--      flag_only_unmatched  true when the only reason to check the line is
--                           that its item found no ingredient
--    Existing rows have item null and flag_only_unmatched false, so they
--    are not touched until the recipe is saved again.
-- 2. Replaces save_recipe() so it stores both columns for every new line.
-- 3. Replaces match_ingredient_line(). After the existing work, when the
--    wording is now an alias of the chosen ingredient (added or kept), it
--    also matches every other line that has the same item, no ingredient,
--    and no fixed_at. Of those, it clears the flag only where
--    flag_only_unmatched is true and the line's latest correction is not
--    a report. The return type changes from text to jsonb:
--      {"alias": "<none|added|kept|taken>", "also_matched": <count>}
--    so the function is dropped and created again.
-- 4. Recreates create_ingredient_for_line(), which calls it. Its result
--    gains also_matched.
--
-- The other lines are matched by the system, not by a person: they get no
-- fixed_at and no parse_corrections record. Only the line the person acted
-- on gets both, as before.
--
-- Both functions stay `security invoker`, so the extra update runs under
-- the caller's row-level security: only admins and editors can see or
-- update recipe_ingredients, and they can reach every recipe's lines.
-- Grants and comments are restated, because a dropped function loses them.
-- Nothing calls either function from a view, policy, or trigger.

-- ---------------------------------------------------------------------
-- recipe_ingredients.item and flag_only_unmatched
-- ---------------------------------------------------------------------

alter table public.recipe_ingredients
  add column item text,
  add column flag_only_unmatched boolean not null default false;

comment on column public.recipe_ingredients.item is
  'The item the parser read from original_text: lowercase, spaces collapsed. Null when there was none, and for lines saved before this column existed (saving the recipe again fills it). match_ingredient_line matches other unmatched lines by it.';
comment on column public.recipe_ingredients.flag_only_unmatched is
  'True when the parser''s only reason to flag the line was that its item found no canonical ingredient. When match_ingredient_line matches the line by its item, it clears needs_review only when this is true.';

-- The lookup in match_ingredient_line reads unmatched lines by item.
create index recipe_ingredients_unmatched_item_idx
  on public.recipe_ingredients (item)
  where canonical_ingredient_id is null and item is not null;

-- ---------------------------------------------------------------------
-- save_recipe
-- ---------------------------------------------------------------------

-- The body of 20261116200000_keep_reported_lines_flagged.sql, with one
-- change: each new line also stores item and flag_only_unmatched from the
-- caller. A missing key gives null and false. Same signature, same return
-- value; the two new input keys are optional.
create or replace function public.save_recipe(recipe jsonb, ingredients jsonb)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  fields record;
  saved_id uuid;
  kept jsonb;
begin
  if recipe is null or pg_catalog.jsonb_typeof(recipe) <> 'object' then
    raise exception 'recipe must be a json object'
      using errcode = '22023';
  end if;
  -- A null array is refused on purpose. Treating it as "no lines" would
  -- wipe a recipe's ingredients by mistake.
  if ingredients is null or pg_catalog.jsonb_typeof(ingredients) <> 'array' then
    raise exception 'ingredients must be a json array'
      using errcode = '22023';
  end if;

  -- Only these keys are read. Any other key is ignored.
  select r.* into fields
  from pg_catalog.jsonb_to_record(recipe) as r(
    id uuid,
    title text,
    source_name text,
    source_url text,
    servings integer,
    steps text[],
    notes text,
    active_minutes integer,
    unattended_minutes integer,
    role public.recipe_role,
    status public.recipe_status,
    rating smallint,
    reviewed boolean,
    exclude_from_fixtures boolean
  );

  if fields.id is null then
    insert into public.recipes (
      title, source_name, source_url, servings, steps, notes,
      active_minutes, unattended_minutes, role, status, rating, reviewed_at,
      exclude_from_fixtures
    )
    values (
      fields.title,
      fields.source_name,
      fields.source_url,
      fields.servings,
      coalesce(fields.steps, '{}'),
      fields.notes,
      fields.active_minutes,
      fields.unattended_minutes,
      coalesce(fields.role, 'either'),
      coalesce(fields.status, 'to_try'),
      fields.rating,
      case when coalesce(fields.reviewed, false) then pg_catalog.now() end,
      coalesce(fields.exclude_from_fixtures, false)
    )
    returning id into saved_id;
  else
    -- Every field is written. A missing key clears the field, except role,
    -- status, steps, and exclude_from_fixtures, which keep their current
    -- value (steps: or an empty list), and reviewed_at, which changes only
    -- when "reviewed" is true.
    update public.recipes as rec
    set title = fields.title,
        source_name = fields.source_name,
        source_url = fields.source_url,
        servings = fields.servings,
        steps = coalesce(fields.steps, rec.steps),
        notes = fields.notes,
        active_minutes = fields.active_minutes,
        unattended_minutes = fields.unattended_minutes,
        role = coalesce(fields.role, rec.role),
        status = coalesce(fields.status, rec.status),
        rating = fields.rating,
        reviewed_at = case
          when coalesce(fields.reviewed, false) then pg_catalog.now()
          else rec.reviewed_at
        end,
        exclude_from_fixtures = coalesce(fields.exclude_from_fixtures, rec.exclude_from_fixtures)
    where rec.id = fields.id
    returning rec.id into saved_id;

    -- No row means the id does not exist, or row-level security hides it.
    if not found then
      raise exception 'recipe not found'
        using errcode = 'P0002';
    end if;
  end if;

  -- The old lines a person fixed, and the old flagged lines whose latest
  -- correction is a report, keyed by (original_text, occurrence). The
  -- latest correction links to the line, or is unlinked with the line's
  -- text (the line it named was replaced by an earlier save). The trigger
  -- on parse_corrections stores the text cut to 300 characters.
  -- A new recipe has none.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'original_text', old.original_text,
           'occurrence', old.occurrence,
           'quantity', old.quantity,
           'quantity_max', old.quantity_max,
           'unit', old.unit,
           'note', old.note,
           'canonical_ingredient_id', old.canonical_ingredient_id,
           'needs_review', old.needs_review,
           'fixed_at', old.fixed_at,
           'reported', old.fixed_at is null
         )), '[]'::jsonb)
  into kept
  from (
    select ri.*,
           pg_catalog.row_number() over (
             partition by ri.original_text order by ri."position"
           ) as occurrence,
           (
             select pc.kind
             from public.parse_corrections as pc
             where pc.recipe_id = saved_id
               and (
                 pc.recipe_ingredient_id = ri.id
                 or (
                   pc.recipe_ingredient_id is null
                   and pc.original_text = pg_catalog.left(ri.original_text, 300)
                 )
               )
             order by pc.created_at desc, (pc.recipe_ingredient_id is not null) desc
             limit 1
           ) as latest_kind
    from public.recipe_ingredients as ri
    where ri.recipe_id = saved_id
  ) as old
  where old.fixed_at is not null
     or (old.needs_review and old.latest_kind = 'reported_wrong');

  delete from public.recipe_ingredients as ri
  where ri.recipe_id = saved_id;

  -- A missing "position" falls back to the line's place in the array.
  -- A line that matches a kept fixed line takes its reading, flag, and
  -- fixed_at. A line that matches a kept reported line takes what the
  -- caller sent, but stays flagged. Every other line takes what the
  -- caller sent. section, item, and flag_only_unmatched always come from
  -- the caller: they describe the parse of the text, which is the same for
  -- a kept line. item is stored lowercase, spaces collapsed, null if blank.
  insert into public.recipe_ingredients (
    recipe_id, "position", section, original_text, quantity, quantity_max,
    unit, canonical_ingredient_id, note, needs_review, fixed_at,
    item, flag_only_unmatched
  )
  select
    saved_id,
    n."position",
    n.section,
    n.original_text,
    case when k.fixed_at is null then n.quantity else k.quantity end,
    case when k.fixed_at is null then n.quantity_max else k.quantity_max end,
    case when k.fixed_at is null then n.unit else k.unit end,
    case when k.fixed_at is null then n.canonical_ingredient_id else k.canonical_ingredient_id end,
    case when k.fixed_at is null then n.note else k.note end,
    case
      when k.fixed_at is not null then k.needs_review
      when k.reported then true
      else n.needs_review
    end,
    k.fixed_at,
    nullif(pg_catalog.btrim(pg_catalog.lower(
      pg_catalog.regexp_replace(n.item, '\s+', ' ', 'g')
    )), ''),
    n.flag_only_unmatched
  from (
    select
      coalesce(i."position", (i.ordinal - 1)::integer) as "position",
      i.section,
      i.original_text,
      i.quantity,
      i.quantity_max,
      i.unit,
      i.canonical_ingredient_id,
      i.note,
      coalesce(i.needs_review, false) as needs_review,
      i.item,
      coalesce(i.flag_only_unmatched, false) as flag_only_unmatched,
      i.ordinal,
      pg_catalog.row_number() over (
        partition by i.original_text
        order by coalesce(i."position", (i.ordinal - 1)::integer), i.ordinal
      ) as occurrence
    from rows from (
      pg_catalog.jsonb_to_recordset(ingredients) as (
        "position" integer,
        section text,
        original_text text,
        quantity numeric,
        quantity_max numeric,
        unit text,
        canonical_ingredient_id uuid,
        note text,
        needs_review boolean,
        item text,
        flag_only_unmatched boolean
      )
    ) with ordinality as i(
      "position", section, original_text, quantity, quantity_max,
      unit, canonical_ingredient_id, note, needs_review, item,
      flag_only_unmatched, ordinal
    )
  ) as n
  left join pg_catalog.jsonb_to_recordset(kept) as k(
    original_text text,
    occurrence bigint,
    quantity numeric,
    quantity_max numeric,
    unit text,
    note text,
    canonical_ingredient_id uuid,
    needs_review boolean,
    fixed_at timestamptz,
    reported boolean
  ) on k.original_text = n.original_text and k.occurrence = n.occurrence
  order by n.ordinal;

  return saved_id;
end;
$$;

comment on function public.save_recipe(jsonb, jsonb) is
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. A new line with the same original_text and occurrence (its place among lines with that text, by position) as an old line with fixed_at set keeps that line''s quantity, quantity_max, unit, note, canonical_ingredient_id, needs_review, and fixed_at. A new line that matches, by the same key, an old line that is flagged, has no fixed_at, and whose latest correction (linked to it, or unlinked with its text) is reported_wrong takes the given reading but stays flagged. Each line also stores item (lowercase, spaces collapsed, null when blank) and flag_only_unmatched (default false) as given, kept lines included. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. Runs as the caller, so row-level security applies. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Drop the two functions whose result changes
-- ---------------------------------------------------------------------

-- create_ingredient_for_line calls match_ingredient_line, so it goes first
-- and comes back last.
drop function public.create_ingredient_for_line(uuid, jsonb, text, jsonb);
drop function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb);

-- ---------------------------------------------------------------------
-- match_ingredient_line
-- ---------------------------------------------------------------------

-- The body of 20261115120000_corrections_gaps.sql, with two changes: it
-- returns jsonb, and when the wording ends up as an alias of this
-- ingredient ('added' or 'kept') it matches the other lines with that
-- item.
--
-- "Match to ingredient", in one transaction: point the line at the
-- ingredient, clear the flag, optionally remember the wording as an alias,
-- record the correction, and match the other lines worded the same way.
-- If any step fails, nothing changes.
--
-- The result is {"alias": ..., "also_matched": ...}. alias says what
-- happened to the wording:
--   'none'    no wording was given, or it is the ingredient's own name
--   'added'   the wording is now an alias of this ingredient
--   'kept'    the wording was already an alias of this ingredient
--   'taken'   the wording is an alias of another ingredient, so it was left
--             alone (the line is still fixed)
-- also_matched counts the other lines that were matched too. It is 0
-- unless alias is 'added' or 'kept'.
--
-- An other line is matched when its item equals the wording, it has no
-- ingredient, and no person has fixed it (fixed_at is null). It gets the
-- ingredient but no fixed_at and no record. Its flag is cleared only when
-- flag_only_unmatched is true and its latest correction is not
-- reported_wrong (the same lookup as save_recipe); otherwise it stays
-- flagged for its other reason.
--
-- kind is matched_ingredient or new_ingredient. create_ingredient_for_line
-- passes new_ingredient. The app passes matched_ingredient.
--
-- It is `security invoker`, so row-level security applies as for direct
-- writes, to the chosen line and to the other lines. A line that does not
-- exist, or that row-level security hides, raises "ingredient line not
-- found".
create function public.match_ingredient_line(
  line_id uuid,
  new_canonical_id uuid,
  add_alias text,
  kind public.correction_kind,
  correction jsonb
)
returns jsonb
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
  alias_result text;
  matched_count integer := 0;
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
    alias_result := 'none';
  else
    insert into public.ingredient_aliases (canonical_ingredient_id, alias)
    values (new_canonical_id, cleaned_alias)
    on conflict (alias) do nothing
    returning id into inserted_id;
    if inserted_id is not null then
      alias_result := 'added';
    else
      select ia.canonical_ingredient_id into owner_id
      from public.ingredient_aliases as ia
      where ia.alias = cleaned_alias;
      alias_result := case when owner_id = new_canonical_id then 'kept' else 'taken' end;
    end if;
  end if;

  -- The other lines with the same wording. The line above already has an
  -- ingredient, so it is not among them.
  if alias_result in ('added', 'kept') then
    update public.recipe_ingredients as ri
    set canonical_ingredient_id = new_canonical_id,
        needs_review = case
          when ri.flag_only_unmatched and coalesce((
            select pc.kind <> 'reported_wrong'
            from public.parse_corrections as pc
            where pc.recipe_id = ri.recipe_id
              and (
                pc.recipe_ingredient_id = ri.id
                or (
                  pc.recipe_ingredient_id is null
                  and pc.original_text = pg_catalog.left(ri.original_text, 300)
                )
              )
            order by pc.created_at desc, (pc.recipe_ingredient_id is not null) desc
            limit 1
          ), true) then false
          else ri.needs_review
        end
    where ri.item = cleaned_alias
      and ri.canonical_ingredient_id is null
      and ri.fixed_at is null
      and ri.id <> line_id;
    get diagnostics matched_count = row_count;
  end if;

  return pg_catalog.jsonb_build_object(
    'alias', alias_result,
    'also_matched', matched_count
  );
end;
$$;

comment on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb) is
  'Matches a line to a canonical ingredient in one transaction: sets the ingredient, clears needs_review, sets fixed_at, records a matched_ingredient or new_ingredient correction, and adds add_alias (trimmed, lowercase) as an alias unless it is blank, the ingredient''s own name, or already an alias. When the alias is added or already on this ingredient, also sets the ingredient on every other visible line whose item equals it and that has no ingredient and no fixed_at; those lines get no fixed_at and no record, and their needs_review is cleared only when flag_only_unmatched is true and their latest correction is not reported_wrong. Returns {"alias": none|added|kept|taken, "also_matched": count}. Runs as the caller, so row-level security applies.';

revoke execute on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb)
  from public, anon, service_role;
grant execute on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------
-- create_ingredient_for_line
-- ---------------------------------------------------------------------

-- The body of 20261115120000_corrections_gaps.sql, with one change: it
-- reads match_ingredient_line's jsonb result and passes on alias and
-- also_matched. Same signature, same security mode, same grants.
--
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
-- Returns a JSON object: ingredient_id, name, created (boolean), alias, and
-- also_matched (the two keys of match_ingredient_line's result).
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
  match_result jsonb;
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

  match_result := public.match_ingredient_line(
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
    'alias', match_result -> 'alias',
    'also_matched', match_result -> 'also_matched'
  );
end;
$$;

comment on function public.create_ingredient_for_line(uuid, jsonb, text, jsonb) is
  'Finds a canonical ingredient by name or alias, or creates it, then matches the line to it with match_ingredient_line, in one transaction. Records new_ingredient when it was created and matched_ingredient when it existed. Returns {ingredient_id, name, created, alias, also_matched}; alias and also_matched are as match_ingredient_line returns them. Runs as the caller, so row-level security applies.';

revoke execute on function public.create_ingredient_for_line(uuid, jsonb, text, jsonb)
  from public, anon, service_role;
grant execute on function public.create_ingredient_for_line(uuid, jsonb, text, jsonb)
  to authenticated;
