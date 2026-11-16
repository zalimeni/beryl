-- Keep reported lines flagged when a recipe is saved (issue #171).
--
-- "Report wrong reading" flags a line and clears its fixed_at. The next
-- save then gave the line whatever flag the caller sent. When the parser
-- did not flag the line, the report dropped out of the "To fix" list.
-- This migration:
--
-- 1. Replaces save_recipe(). An old line that is flagged, has no
--    fixed_at, and whose latest correction is reported_wrong is kept
--    too, by the same (original_text, occurrence) key as a fixed line.
--    A new line with that key takes the caller's reading but stays
--    flagged. Every other line is saved as before.
-- 2. Updates the comment on parse_corrections.recipe_ingredient_id.
--
-- The latest correction of an old line is the newest parse_corrections
-- row of this recipe that links to the line, or that is unlinked and has
-- the line's text. Lines get new ids on every save, so after one save a
-- report is no longer linked; the text keeps it found on later saves.
-- Every unlinked row of this recipe is older than every line it has now,
-- so a linked row, when there is one, is always the newest.
--
-- save_recipe runs as the caller. Admins and editors may read
-- parse_corrections (select grant and policy), and only they may update
-- a recipe, so the lookup sees every row it needs. No data, table,
-- policy, or grant changes.

-- ---------------------------------------------------------------------
-- save_recipe
-- ---------------------------------------------------------------------

-- The body of 20261116190000_keep_line_fixes.sql, with one change: an old
-- line whose report is its latest correction also carries over, and only
-- its flag is kept. Same signature, same return value, same input keys.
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
  -- caller sent. section always comes from the caller.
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
    case
      when k.fixed_at is not null then k.needs_review
      when k.reported then true
      else n.needs_review
    end,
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
    fixed_at timestamptz,
    reported boolean
  ) on k.original_text = n.original_text and k.occurrence = n.occurrence
  order by n.ordinal;

  return saved_id;
end;
$$;

comment on function public.save_recipe(jsonb, jsonb) is
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. A new line with the same original_text and occurrence (its place among lines with that text, by position) as an old line with fixed_at set keeps that line''s quantity, quantity_max, unit, note, canonical_ingredient_id, needs_review, and fixed_at. A new line that matches, by the same key, an old line that is flagged, has no fixed_at, and whose latest correction (linked to it, or unlinked with its text) is reported_wrong takes the given reading but stays flagged. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. Runs as the caller, so row-level security applies. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- parse_corrections.recipe_ingredient_id
-- ---------------------------------------------------------------------

comment on column public.parse_corrections.recipe_ingredient_id is
  'The line, while it exists. Best effort: a recipe save keeps the reading of a fixed line whose text is unchanged, but still gives every line a new id, so the save sets this to null. The record keeps its text, readings, and recipe, and stands alone without it.';
