-- Drop the recipe rating (#380). The household does not use it.
--
-- 1. recipe_list exposed rating in the middle of its columns, so the view
--    is dropped and made again without it (create or replace cannot drop
--    a column). Nothing in SQL depends on recipe_list. The definition,
--    column order, comments, security_invoker and grants are those of
--    20261126050000_recipe_list_marker_wordings.sql, minus rating.
-- 2. save_recipe() no longer reads or writes rating. A "rating" key in
--    its input is ignored, because only the listed keys are read, so an
--    older client or the connector does not fail. Same signature, same
--    return value, security invoker, same grants. The body is that of
--    20261126040000_recipe_ingredient_buy_as.sql minus rating.
--    save_recipe_recording_edits() only calls save_recipe() and does not
--    name rating, so it needs no change.
-- 3. recipes.rating is dropped, with its recipes_rating_range check.
--    Stored ratings are deleted.

drop view public.recipe_list;

create view public.recipe_list
with (security_invoker = true) as
  select
    rec.id,
    rec.title,
    rec.status,
    rec.role,
    rec.active_minutes,
    rec.unattended_minutes,
    rec.reviewed_at,
    rec.updated_at,
    exists (
      select 1
      from public.recipe_ingredients as fl
      where fl.recipe_id = rec.id
        and fl.needs_review
    ) as needs_review,
    pg_catalog.lower(
      pg_catalog.concat_ws(
        ' ',
        rec.title,
        coalesce(rec.source_name, ''),
        coalesce(rec.notes, ''),
        coalesce(
          (
            select pg_catalog.string_agg(ri.original_text, ' ' order by ri."position")
            from public.recipe_ingredients as ri
            where ri.recipe_id = rec.id
          ),
          ''
        )
      )
    ) as search_text,
    rec.tags,
    rec.courses,
    rec.image_path,
    (
      exists (
        select 1
        from public.recipe_ingredients as fl
        where fl.recipe_id = rec.id
          and fl.needs_review
      )
      and not exists (
        select 1
        from public.lines_to_fix as l
        where l.recipe_id = rec.id
      )
    ) as unmatched_only
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when the recipe has at least one flagged ingredient line (recipe_ingredients.needs_review), a line to fix or a new wording. The same rule as the To fix badge (attention_summary.recipes_with_flagged_lines).';
comment on column public.recipe_list.search_text is
  'Lowercase title, source name, notes, and ingredient lines, joined by spaces. For search only.';
comment on column public.recipe_list.tags is
  'The recipe''s tags. The list filters with tags @> array[tag].';
comment on column public.recipe_list.courses is
  'The recipe''s courses. The list filters with courses @> array[course].';
comment on column public.recipe_list.image_path is
  'Path of the recipe picture in the recipe-images bucket, or null. The list shows the thumbnail beside it.';
comment on column public.recipe_list.unmatched_only is
  'True when the recipe has flagged lines and every one is only a new wording (none is in lines_to_fix). False when any line needs a person to read it, and false when no line is flagged. Read it with needs_review.';

revoke all on table public.recipe_list
  from public, anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;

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
  kept_buy jsonb;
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

  -- An optional "buyAs" key on a line is null or one of the grocery_buy_as
  -- values. Anything else is refused before a row is written.
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(ingredients) as e(line)
    where pg_catalog.jsonb_typeof(e.line) = 'object'
      and e.line ? 'buyAs'
      and pg_catalog.jsonb_typeof(e.line -> 'buyAs') <> 'null'
      and (
        pg_catalog.jsonb_typeof(e.line -> 'buyAs') <> 'string'
        or (e.line ->> 'buyAs') <> all (
          pg_catalog.enum_range(null::public.grocery_buy_as)::text[]
        )
      )
  ) then
    raise exception 'buyAs must be null, pantry, whole, or measured'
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
    reviewed boolean,
    exclude_from_fixtures boolean,
    tags text[],
    courses public.recipe_course[]
  );

  if fields.id is null then
    insert into public.recipes (
      title, source_name, source_url, servings, steps, notes,
      active_minutes, unattended_minutes, role, status, reviewed_at,
      exclude_from_fixtures, tags, courses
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
      case when coalesce(fields.reviewed, false) then pg_catalog.now() end,
      coalesce(fields.exclude_from_fixtures, false),
      coalesce(fields.tags, '{}'),
      coalesce(fields.courses, '{}')
    )
    returning id into saved_id;
  else
    -- Every field is written. A missing key clears the field, except role,
    -- status, steps, exclude_from_fixtures, tags, and courses, which keep their
    -- current value (steps: or an empty list), and reviewed_at, which
    -- changes only when "reviewed" is true.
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
        reviewed_at = case
          when coalesce(fields.reviewed, false) then pg_catalog.now()
          else rec.reviewed_at
        end,
        exclude_from_fixtures = coalesce(fields.exclude_from_fixtures, rec.exclude_from_fixtures),
        tags = coalesce(fields.tags, rec.tags),
        courses = coalesce(fields.courses, rec.courses)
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

  -- The old lines that carry a buy-as override, keyed like the fixed lines.
  -- A new line that sends no "buyAs" key takes the override of the old line
  -- with the same key. A line that sends the key, even as null, takes what
  -- it sent.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'original_text', old.original_text,
           'occurrence', old.occurrence,
           'buy_as', old.buy_as
         )), '[]'::jsonb)
  into kept_buy
  from (
    select ri.original_text, ri.buy_as,
           pg_catalog.row_number() over (
             partition by ri.original_text order by ri."position"
           ) as occurrence
    from public.recipe_ingredients as ri
    where ri.recipe_id = saved_id
  ) as old
  where old.buy_as is not null;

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
    item, flag_only_unmatched, buy_as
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
    n.flag_only_unmatched,
    case
      when n.has_buy_as then n.buy_as::public.grocery_buy_as
      else b.buy_as::public.grocery_buy_as
    end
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
      coalesce(pg_catalog.jsonb_typeof(raw.line) = 'object' and raw.line ? 'buyAs', false)
        as has_buy_as,
      i."buyAs" as buy_as,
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
        flag_only_unmatched boolean,
        "buyAs" text
      )
    ) with ordinality as i(
      "position", section, original_text, quantity, quantity_max,
      unit, canonical_ingredient_id, note, needs_review, item,
      flag_only_unmatched, "buyAs", ordinal
    )
    left join pg_catalog.jsonb_array_elements(ingredients) with ordinality
      as raw(line, ordinal) on raw.ordinal = i.ordinal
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
  left join pg_catalog.jsonb_to_recordset(kept_buy) as b(
    original_text text,
    occurrence bigint,
    buy_as text
  ) on b.original_text = n.original_text and b.occurrence = n.occurrence
  order by n.ordinal;

  return saved_id;
end;
$$;

comment on function public.save_recipe(jsonb, jsonb) is
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. A new line with the same original_text and occurrence (its place among lines with that text, by position) as an old line with fixed_at set keeps that line''s quantity, quantity_max, unit, note, canonical_ingredient_id, needs_review, and fixed_at. A new line that matches, by the same key, an old line that is flagged, has no fixed_at, and whose latest correction (linked to it, or unlinked with its text) is reported_wrong takes the given reading but stays flagged. Each line also stores item (lowercase, spaces collapsed, null when blank) and flag_only_unmatched (default false) as given, kept lines included. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. The optional key tags (an array of text) sets the tags: absent or null means unchanged on update and none on insert. The optional key courses (an array of recipe_course values) sets the courses the same way: absent or null means unchanged on update and none on insert. Each line may carry buyAs: absent keeps the override of the old line with the same original_text and occurrence, null clears it, pantry, whole, or measured sets it, and any other value raises 22023. Runs as the caller, so row-level security applies. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;

alter table public.recipes drop column rating;
