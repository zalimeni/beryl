-- Keep line fixes when a recipe is saved again (issue #121).
--
-- save_recipe() replaces every ingredient line on each save, and the app
-- sends the parser's reading for every line. So a line a person fixed went
-- back to the parser's reading, and was flagged again, even when only the
-- title changed. This migration:
--
-- 1. Adds recipe_ingredients.fixed_at: when a person last set the line's
--    reading by hand. Null means no person has touched the reading.
-- 2. Sets fixed_at in the functions that fix a line:
--      fix_ingredient_line()      "Fix reading"
--      resolve_ingredient_line()  "Match to ingredient" and "New ingredient"
--                                 (match_ingredient_line calls it)
--      record_line_correction()   confirmed_right ("Looks right") sets it;
--                                 reported_wrong clears it
-- 3. Replaces save_recipe(). Before the old lines are deleted, it keeps the
--    fixed ones, keyed by (original_text, occurrence). The occurrence is the
--    line's place among the lines with the same text, by position: the
--    first "salt" is 1, the second is 2. A new line with the same key takes
--    the kept reading, flag, and fixed_at. Every other new line takes what
--    the caller sent, as before. The text is compared exactly, so a line
--    whose text changed is a new line.
--
-- Each function keeps its signature, its security mode, its search path, and
-- its grants. Nothing else changes: no new table, policy, or grant. The
-- table-level grants on recipe_ingredients already cover the new column.
--
-- Lines still get new ids on every save. parse_corrections rows keep their
-- text, reading, and recipe; their recipe_ingredient_id becomes null when
-- the old line is deleted, as before. See docs/recipes.md.

-- ---------------------------------------------------------------------
-- recipe_ingredients.fixed_at
-- ---------------------------------------------------------------------

alter table public.recipe_ingredients
  add column fixed_at timestamptz;
comment on column public.recipe_ingredients.fixed_at is
  'When a person last set this line''s reading by hand: Fix reading, Match to ingredient, New ingredient, or Looks right. Null when no person has touched the reading, or after Report wrong reading. save_recipe keeps the reading of a fixed line whose text is unchanged.';
-- ---------------------------------------------------------------------
-- record_line_correction
-- ---------------------------------------------------------------------

-- The body of 20261115080000_parse_corrections.sql, with one change:
-- confirmed_right also sets fixed_at, and reported_wrong clears it.
create or replace function public.record_line_correction(
  line_id uuid,
  kind public.correction_kind,
  parsed jsonb,
  corrected jsonb,
  parser_version text,
  flag_reasons text[]
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  line record;
  reading jsonb;
begin
  if kind is null then
    raise exception 'a kind is required'
      using errcode = '22023';
  end if;
  if parsed is null or pg_catalog.jsonb_typeof(parsed) <> 'object' then
    raise exception 'parsed must be a json object'
      using errcode = '22023';
  end if;
  if corrected is not null and pg_catalog.jsonb_typeof(corrected) <> 'object' then
    raise exception 'corrected must be a json object'
      using errcode = '22023';
  end if;

  select ri.quantity, ri.quantity_max, ri.unit, ri.note, ci.name as ingredient
  into line
  from public.recipe_ingredients as ri
  left join public.canonical_ingredients as ci on ci.id = ri.canonical_ingredient_id
  where ri.id = line_id;

  if not found then
    raise exception 'ingredient line not found'
      using errcode = 'P0002';
  end if;

  reading := case
    when kind in ('reported_wrong', 'line_edited') then null
    when corrected is not null then corrected
    else pg_catalog.jsonb_build_object(
      'quantity', line.quantity,
      'quantityMax', line.quantity_max,
      'unit', line.unit,
      'note', line.note,
      'ingredient', line.ingredient
    )
  end;

  insert into public.parse_corrections (
    recipe_ingredient_id, parser_version, parsed, corrected, kind, flag_reasons
  )
  values (
    line_id, parser_version, parsed, reading, kind, coalesce(flag_reasons, '{}')
  );

  if kind = 'reported_wrong' then
    update public.recipe_ingredients as ri
    set needs_review = true,
        fixed_at = null
    where ri.id = line_id;
  elsif kind = 'confirmed_right' then
    update public.recipe_ingredients as ri
    set needs_review = false,
        fixed_at = pg_catalog.now()
    where ri.id = line_id;
  end if;
end;
$$;

comment on function public.record_line_correction(uuid, public.correction_kind, jsonb, jsonb, text, text[]) is
  'Adds one parse_corrections row for a line. original_text and recipe_id come from the line. When corrected is null, it is built from the line as it is now (quantity, quantityMax, unit, note, and the ingredient name); it is always null for reported_wrong and line_edited. reported_wrong also sets needs_review and clears fixed_at; confirmed_right clears needs_review and sets fixed_at to now. Runs as the caller, so row-level security applies. Raises "ingredient line not found" when no visible line has that id.';

revoke execute on function public.record_line_correction(uuid, public.correction_kind, jsonb, jsonb, text, text[])
  from public, anon, service_role;
grant execute on function public.record_line_correction(uuid, public.correction_kind, jsonb, jsonb, text, text[])
  to authenticated;

-- ---------------------------------------------------------------------
-- fix_ingredient_line
-- ---------------------------------------------------------------------

-- The body of 20261115080000_parse_corrections.sql, with one change: the
-- update also sets fixed_at.
create or replace function public.fix_ingredient_line(
  line_id uuid,
  reading jsonb,
  correction jsonb
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  reasons text[];
begin
  if reading is null or pg_catalog.jsonb_typeof(reading) <> 'object' then
    raise exception 'reading must be a json object'
      using errcode = '22023';
  end if;
  if correction is null or pg_catalog.jsonb_typeof(correction) <> 'object' then
    raise exception 'correction must be a json object'
      using errcode = '22023';
  end if;

  -- Check the types first, so a wrong type gives a plain message instead of
  -- a cast error.
  if reading ? 'quantity'
     and pg_catalog.jsonb_typeof(reading -> 'quantity') not in ('number', 'null') then
    raise exception 'quantity must be a number or null' using errcode = '22023';
  end if;
  if reading ? 'quantity_max'
     and pg_catalog.jsonb_typeof(reading -> 'quantity_max') not in ('number', 'null') then
    raise exception 'quantity_max must be a number or null' using errcode = '22023';
  end if;
  if reading ? 'unit'
     and pg_catalog.jsonb_typeof(reading -> 'unit') not in ('string', 'null') then
    raise exception 'unit must be text or null' using errcode = '22023';
  end if;
  if reading ? 'note'
     and pg_catalog.jsonb_typeof(reading -> 'note') not in ('string', 'null') then
    raise exception 'note must be text or null' using errcode = '22023';
  end if;
  if reading ? 'canonical_ingredient_id'
     and pg_catalog.jsonb_typeof(reading -> 'canonical_ingredient_id') not in ('string', 'null') then
    raise exception 'canonical_ingredient_id must be a uuid or null' using errcode = '22023';
  end if;
  if char_length(reading ->> 'unit') > 40 then
    raise exception 'unit is too long' using errcode = '22023';
  end if;
  if char_length(reading ->> 'note') > 300 then
    raise exception 'note is too long' using errcode = '22023';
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

  update public.recipe_ingredients as ri
  set quantity = case when reading ? 'quantity'
        then (reading ->> 'quantity')::numeric else ri.quantity end,
      quantity_max = case when reading ? 'quantity_max'
        then (reading ->> 'quantity_max')::numeric else ri.quantity_max end,
      unit = case when reading ? 'unit'
        then reading ->> 'unit' else ri.unit end,
      note = case when reading ? 'note'
        then reading ->> 'note' else ri.note end,
      canonical_ingredient_id = case when reading ? 'canonical_ingredient_id'
        then (reading ->> 'canonical_ingredient_id')::uuid else ri.canonical_ingredient_id end,
      needs_review = false,
      fixed_at = pg_catalog.now()
  where ri.id = line_id;

  if not found then
    raise exception 'ingredient line not found'
      using errcode = 'P0002';
  end if;

  perform public.record_line_correction(
    line_id,
    'fixed_reading',
    correction -> 'parsed',
    null,
    correction ->> 'parser_version',
    reasons
  );
end;
$$;

comment on function public.fix_ingredient_line(uuid, jsonb, jsonb) is
  'Corrects a line by hand in one transaction: updates quantity, quantity_max, unit, note, and canonical_ingredient_id from the keys present in reading, clears needs_review, sets fixed_at to now, and records a fixed_reading correction. The original text comes from the line and the corrected reading is built from the updated line. Runs as the caller, so row-level security and the check constraints apply. Raises "ingredient line not found" when no visible line has that id. A failed update records nothing.';

revoke execute on function public.fix_ingredient_line(uuid, jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.fix_ingredient_line(uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- resolve_ingredient_line
-- ---------------------------------------------------------------------

-- The body of 20261115070000_needs_attention.sql, with one change: the
-- update also sets fixed_at. match_ingredient_line() and
-- create_ingredient_for_line() call this, so "Match to ingredient" and "New
-- ingredient" set it too.
create or replace function public.resolve_ingredient_line(
  line_id uuid,
  new_canonical_id uuid,
  add_alias text default null
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  cleaned_alias text := nullif(pg_catalog.btrim(pg_catalog.lower(add_alias)), '');
begin
  if new_canonical_id is null then
    raise exception 'an ingredient is required'
      using errcode = '22023';
  end if;

  update public.recipe_ingredients as ri
  set canonical_ingredient_id = new_canonical_id,
      needs_review = false,
      fixed_at = pg_catalog.now()
  where ri.id = line_id;

  if not found then
    raise exception 'ingredient line not found'
      using errcode = 'P0002';
  end if;

  -- An alias that already exists is left alone, whichever ingredient it
  -- points to. The line is fixed either way.
  if cleaned_alias is not null then
    insert into public.ingredient_aliases (canonical_ingredient_id, alias)
    values (new_canonical_id, cleaned_alias)
    on conflict do nothing;
  end if;
end;
$$;

comment on function public.resolve_ingredient_line(uuid, uuid, text) is
  'Points an ingredient line at a canonical ingredient, clears its needs_review flag, and sets fixed_at to now. When add_alias is not blank, also adds it (trimmed, lowercase) as an alias of that ingredient, unless the alias already exists. Runs as the caller, so row-level security applies. Raises "ingredient line not found" when no visible line has that id.';

revoke execute on function public.resolve_ingredient_line(uuid, uuid, text)
  from public, anon, service_role;
grant execute on function public.resolve_ingredient_line(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- save_recipe
-- ---------------------------------------------------------------------

-- The body of 20261115080000_parse_corrections.sql, with one change: the
-- reading of a fixed line carries over to the new line with the same text
-- and occurrence. Same signature, same return value, same input keys.
--
-- The occurrence counts every line with that text, fixed or not, so the
-- second "salt" stays the second "salt" when only it was fixed. The kept
-- lines are held in a jsonb value, because the old rows are gone by the
-- time the new ones are inserted. jsonb keeps numeric values exact.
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

  -- The old lines a person fixed, keyed by (original_text, occurrence).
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
           'fixed_at', old.fixed_at
         )), '[]'::jsonb)
  into kept
  from (
    select ri.*,
           pg_catalog.row_number() over (
             partition by ri.original_text order by ri."position"
           ) as occurrence
    from public.recipe_ingredients as ri
    where ri.recipe_id = saved_id
  ) as old
  where old.fixed_at is not null;

  delete from public.recipe_ingredients as ri
  where ri.recipe_id = saved_id;

  -- A missing "position" falls back to the line's place in the array.
  -- A line that matches a kept one takes its reading, flag, and fixed_at.
  -- Every other line takes what the caller sent. section always comes from
  -- the caller.
  insert into public.recipe_ingredients (
    recipe_id, "position", section, original_text, quantity, quantity_max,
    unit, canonical_ingredient_id, note, needs_review, fixed_at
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
    case when k.fixed_at is null then n.needs_review else k.needs_review end,
    k.fixed_at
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
        needs_review boolean
      )
    ) with ordinality as i(
      "position", section, original_text, quantity, quantity_max,
      unit, canonical_ingredient_id, note, needs_review, ordinal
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
    fixed_at timestamptz
  ) on k.original_text = n.original_text and k.occurrence = n.occurrence
  order by n.ordinal;

  return saved_id;
end;
$$;

comment on function public.save_recipe(jsonb, jsonb) is
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. A new line with the same original_text and occurrence (its place among lines with that text, by position) as an old line with fixed_at set keeps that line''s quantity, quantity_max, unit, note, canonical_ingredient_id, needs_review, and fixed_at. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. Runs as the caller, so row-level security applies. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;
