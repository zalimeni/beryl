-- Courses on recipes (issue #306).
--
-- Not every recipe is a meal. This migration adds a fixed course to each
-- recipe, next to the free tags: main, side, dessert, breakfast, baking,
-- snack, drink, or component. A recipe can have several, or none.
--
-- 1. Adds the enum public.recipe_course.
-- 2. Adds public.is_course_set(recipe_course[]), a pure check for a valid
--    set of courses: one-dimensional, no null, no repeats.
-- 3. Adds recipes.courses recipe_course[] not null default '{}' with a
--    check that uses it.
-- 4. Applies the tag rule once to existing rows: a tag that is a course name
--    or a known synonym (case ignored) becomes that course and is dropped
--    from the tags. The synonym list below is the same as
--    packages/core/src/recipes/courses.ts; a test keeps them in step.
-- 5. Replaces save_recipe() so it reads and writes courses. A missing key
--    keeps the current courses on update and gives none on insert.
-- 6. Replaces the recipe_list view to add courses as its last column.
--
-- Rows are protected by the policies on public.recipes, which do not
-- change. The new column takes the table's existing grants.

-- ---------------------------------------------------------------------
-- The enum
-- ---------------------------------------------------------------------

create type public.recipe_course as enum (
  'main', 'side', 'dessert', 'breakfast', 'baking', 'snack', 'drink', 'component'
);
comment on type public.recipe_course is
  'What a recipe is for. A main can be a meal on its own. The others go with a meal or stand apart. component covers sauces, stocks, dressings, and the like.';

-- ---------------------------------------------------------------------
-- Helper: a valid set of courses
-- ---------------------------------------------------------------------

-- Check constraints cannot hold a subquery, so the rule lives in a function,
-- as in is_tag_set. It is pure and immutable.
create function public.is_course_set(courses public.recipe_course[])
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select courses is not null
    and coalesce(pg_catalog.array_ndims(courses), 1) = 1
    and not exists (
      select 1 from pg_catalog.unnest(courses) as c where c is null
    )
    and pg_catalog.cardinality(courses) = (
      select pg_catalog.count(distinct c) from pg_catalog.unnest(courses) as c
    );
$$;
comment on function public.is_course_set(public.recipe_course[]) is
  'True when the array is one-dimensional, has no null, and none repeats. An empty array is valid.';

-- A check constraint runs the function as the writing role, so the signed-in
-- roles that write recipes need execute. anon never reaches the table.
-- service_role holds no right on recipes (see supabase/README.md), so it
-- gets none here.
revoke execute on function public.is_course_set(public.recipe_course[])
  from public, anon, service_role;
grant execute on function public.is_course_set(public.recipe_course[]) to authenticated;

-- ---------------------------------------------------------------------
-- recipes.courses
-- ---------------------------------------------------------------------

alter table public.recipes
  add column courses public.recipe_course[] not null default '{}',
  add constraint recipes_courses_valid check (public.is_course_set(courses));

comment on column public.recipes.courses is
  'What the recipe is for: any of main, side, dessert, breakfast, baking, snack, drink, component. No repeats. Empty when not yet chosen.';

-- ---------------------------------------------------------------------
-- One-off: apply the tag rule to existing rows
-- ---------------------------------------------------------------------

-- A tag is stored lowercase with single spaces (is_tag_set), so it is
-- compared as it is. Each matched tag adds its course and leaves the tags.
-- Courses come out in the enum's order. A row with no matching tag is not
-- touched. A touched row gets a new updated_at, from the usual trigger.
with synonym (word, course) as (
  values
    ('main', 'main'), ('mains', 'main'), ('main course', 'main'),
    ('main courses', 'main'), ('main dish', 'main'), ('main dishes', 'main'),
    ('dinner', 'main'), ('dinners', 'main'), ('supper', 'main'),
    ('entree', 'main'), ('entrees', 'main'),
    ('side', 'side'), ('sides', 'side'), ('side dish', 'side'),
    ('side dishes', 'side'),
    ('dessert', 'dessert'), ('desserts', 'dessert'), ('pudding', 'dessert'),
    ('puddings', 'dessert'), ('sweet', 'dessert'), ('sweets', 'dessert'),
    ('breakfast', 'breakfast'), ('breakfasts', 'breakfast'), ('brunch', 'breakfast'),
    ('baking', 'baking'), ('bread', 'baking'), ('breads', 'baking'),
    ('cake', 'baking'), ('cakes', 'baking'), ('biscuit', 'baking'),
    ('biscuits', 'baking'), ('cookie', 'baking'), ('cookies', 'baking'),
    ('snack', 'snack'), ('snacks', 'snack'),
    ('drink', 'drink'), ('drinks', 'drink'), ('beverage', 'drink'),
    ('beverages', 'drink'), ('cocktail', 'drink'), ('cocktails', 'drink'),
    ('component', 'component'), ('components', 'component'),
    ('basic', 'component'), ('basics', 'component'), ('sauce', 'component'),
    ('sauces', 'component'), ('stock', 'component'), ('stocks', 'component'),
    ('dressing', 'component'), ('dressings', 'component'),
    ('condiment', 'component'), ('condiments', 'component'),
    ('spice mix', 'component'), ('spice mixes', 'component'),
    ('marinade', 'component'), ('marinades', 'component')
),
found as (
  select
    rec.id,
    coalesce(
      array_agg(distinct s.course::public.recipe_course)
        filter (where s.course is not null),
      '{}'
    ) as courses,
    coalesce(
      array_agg(t.tag order by t.ord) filter (where s.course is null),
      '{}'
    ) as tags
  from public.recipes as rec
  cross join lateral unnest(rec.tags) with ordinality as t(tag, ord)
  left join synonym as s on s.word = t.tag
  group by rec.id
  having bool_or(s.course is not null)
)
update public.recipes as rec
set courses = found.courses,
    tags = found.tags
from found
where rec.id = found.id;

-- ---------------------------------------------------------------------
-- save_recipe
-- ---------------------------------------------------------------------

-- The body of 20261117010000_recipe_tags.sql, with one change: the recipe
-- also reads and writes courses. A missing (or null) key keeps the current
-- courses on update and gives an empty list on insert, like tags. Same
-- signature, same return value, same security invoker; the new input key is
-- optional. An unknown course name is refused (22P02) and a repeat fails
-- the check constraint on recipes.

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
    tags text[],
    courses public.recipe_course[]
  );

  if fields.id is null then
    insert into public.recipes (
      title, source_name, source_url, servings, steps, notes,
      active_minutes, unattended_minutes, role, status, rating, reviewed_at,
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
      fields.rating,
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
        rating = fields.rating,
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
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. A new line with the same original_text and occurrence (its place among lines with that text, by position) as an old line with fixed_at set keeps that line''s quantity, quantity_max, unit, note, canonical_ingredient_id, needs_review, and fixed_at. A new line that matches, by the same key, an old line that is flagged, has no fixed_at, and whose latest correction (linked to it, or unlinked with its text) is reported_wrong takes the given reading but stays flagged. Each line also stores item (lowercase, spaces collapsed, null when blank) and flag_only_unmatched (default false) as given, kept lines included. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. The optional key tags (an array of text) sets the tags: absent or null means unchanged on update and none on insert. The optional key courses (an array of recipe_course values) sets the courses the same way: absent or null means unchanged on update and none on insert. Runs as the caller, so row-level security applies. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- View: recipe_list
-- ---------------------------------------------------------------------

-- The view of 20261121120000_recipe_list_marker.sql, with courses added as
-- the last column, so create or replace view keeps the existing columns.
-- The view stays security_invoker, so row-level security applies.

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
      from public.lines_to_fix as l
      where l.recipe_id = rec.id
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
    rec.courses
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when the recipe has at least one line in lines_to_fix: a flagged line that is not a new wording. The same rule as the Import badge.';
comment on column public.recipe_list.search_text is
  'Lowercase title, source name, notes, and ingredient lines, joined by spaces. For search only.';
comment on column public.recipe_list.tags is
  'The recipe''s tags. The list filters with tags @> array[tag].';
comment on column public.recipe_list.courses is
  'The recipe''s courses. The list filters with courses @> array[course].';

-- create or replace keeps the grants, and they are stated again so this file
-- stands alone, exactly as before. anon gets nothing.
revoke all on table public.recipe_list from anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;
