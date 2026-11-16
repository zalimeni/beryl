-- Tags on recipes (issue #141).
--
-- Recipes had a role and a status and no other grouping. This migration:
--
-- 1. Adds public.is_tag_set(text[]), a pure check for a valid list of
--    tags: at most 20, each 1 to 40 characters, lowercase, no space at
--    either end, no comma, no control character, and no repeats.
-- 2. Adds recipes.tags text[] not null default '{}' with a check that uses
--    it, and a GIN index for the list's "contains this tag" filter.
-- 3. Replaces save_recipe() so it reads and writes tags. A missing key
--    keeps the current tags on update and gives none on insert.
-- 4. Replaces the recipe_list view to add tags as its last column.
--
-- The editor and the Paprika import apply the same rules before they
-- save (packages/core/src/paprika/tags.ts). The comma rule keeps the
-- editor's comma-separated field able to show every stored tag.

-- ---------------------------------------------------------------------
-- Helper: a valid list of tags
-- ---------------------------------------------------------------------

-- Check constraints cannot hold a subquery, so the rules live in a
-- function, as in is_weekday_set. It is pure and immutable.
create function public.is_tag_set(tags text[])
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select tags is not null
    and coalesce(pg_catalog.array_ndims(tags), 1) = 1
    and pg_catalog.cardinality(tags) <= 20
    and not exists (
      select 1
      from pg_catalog.unnest(tags) as t
      where t is null
         or pg_catalog.char_length(t) not between 1 and 40
         or t <> pg_catalog.lower(t)
         or t <> pg_catalog.btrim(t)
         or pg_catalog.strpos(t, ',') > 0
         or t operator(pg_catalog.~) '[[:cntrl:]]'
    )
    and pg_catalog.cardinality(tags) = (
      select pg_catalog.count(distinct t) from pg_catalog.unnest(tags) as t
    );
$$;
comment on function public.is_tag_set(text[]) is
  'True when the array is one-dimensional with at most 20 elements, each 1 to 40 characters, lowercase, with no space at either end, no comma, and no control character, and none repeats. An empty array is valid.';

-- A check constraint runs the function as the writing role, so the roles
-- that write recipes need execute. anon never reaches the table.
revoke execute on function public.is_tag_set(text[]) from public, anon;
grant execute on function public.is_tag_set(text[]) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- recipes.tags
-- ---------------------------------------------------------------------

alter table public.recipes
  add column tags text[] not null default '{}',
  add constraint recipes_tags_valid check (public.is_tag_set(tags));

comment on column public.recipes.tags is
  'Short lowercase labels that group recipes, such as soup or weeknight. At most 20, each 1 to 40 characters, no commas, no repeats (see is_tag_set). Empty when none.';

-- The list filters with tags @> array[tag].
create index recipes_tags_idx on public.recipes using gin (tags);

-- ---------------------------------------------------------------------
-- save_recipe
-- ---------------------------------------------------------------------

-- The body of 20261116210000_match_same_wording.sql, with one change: the
-- recipe also reads and writes tags. A missing (or null) key keeps the
-- current tags on update and gives an empty list on insert, like steps.
-- Same signature, same return value; the new input key is optional. The
-- check constraint on recipes validates the tags.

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
    exclude_from_fixtures boolean,
    tags text[]
  );

  if fields.id is null then
    insert into public.recipes (
      title, source_name, source_url, servings, steps, notes,
      active_minutes, unattended_minutes, role, status, rating, reviewed_at,
      exclude_from_fixtures, tags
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
      coalesce(fields.exclude_from_fixtures, false),
      coalesce(fields.tags, '{}')
    )
    returning id into saved_id;
  else
    -- Every field is written. A missing key clears the field, except role,
    -- status, steps, exclude_from_fixtures, and tags, which keep their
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
        rating = fields.rating,
        reviewed_at = case
          when coalesce(fields.reviewed, false) then pg_catalog.now()
          else rec.reviewed_at
        end,
        exclude_from_fixtures = coalesce(fields.exclude_from_fixtures, rec.exclude_from_fixtures),
        tags = coalesce(fields.tags, rec.tags)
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
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. A new line with the same original_text and occurrence (its place among lines with that text, by position) as an old line with fixed_at set keeps that line''s quantity, quantity_max, unit, note, canonical_ingredient_id, needs_review, and fixed_at. A new line that matches, by the same key, an old line that is flagged, has no fixed_at, and whose latest correction (linked to it, or unlinked with its text) is reported_wrong takes the given reading but stays flagged. Each line also stores item (lowercase, spaces collapsed, null when blank) and flag_only_unmatched (default false) as given, kept lines included. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. The optional key tags (an array of text) sets the tags: absent or null means unchanged on update and none on insert. Runs as the caller, so row-level security applies. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- View: recipe_list
-- ---------------------------------------------------------------------

-- The view of 20261117000000_recipe_list_search_text.sql, with tags added
-- as the last column, so create or replace view keeps the existing columns.
-- search_text does not change: a tag is found by the tag filter.

create or replace view public.recipe_list
with (security_invoker = true) as
  select
    rec.id,
    rec.title,
    rec.status,
    rec.role,
    rec.rating,
    rec.active_minutes,
    rec.unattended_minutes,
    rec.reviewed_at,
    rec.updated_at,
    exists (
      select 1
      from public.recipe_ingredients as ri
      where ri.recipe_id = rec.id and ri.needs_review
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
    rec.tags
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when any ingredient line of the recipe has needs_review set.';
comment on column public.recipe_list.search_text is
  'Lowercase title, source name, notes, and ingredient lines, joined by spaces. For search only.';
comment on column public.recipe_list.tags is
  'The recipe''s tags. The list filters with tags @> array[tag].';

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

-- Explicit grants, as in the earlier migrations. anon gets nothing.
revoke all on table public.recipe_list from anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;
