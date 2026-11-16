-- List new ingredient wordings apart from doubtful lines (issue #129).
--
-- One flag, needs_review, covers two things: a doubtful reading, and an
-- item the catalog has not seen yet. The second is far more common and
-- needs one decision per wording, not one per line. This migration splits
-- them:
--
-- 1. A view public.unmatched_wordings: one row per wording (the item the
--    parser read) whose only problem is that it found no ingredient, with
--    how many lines and recipes use it. These are the "New ingredients".
-- 2. A view public.lines_to_fix: every other flagged line. These are the
--    "Ingredient lines to check". The app embeds it under recipes.
-- 3. public.attention_summary now counts lines_to_fix for its two line
--    counts, so the Import tab badge leaves new wordings out, and it gains
--    a fourth column, unmatched_wordings.
--
-- A line is a new-wording line when all of these hold:
--   needs_review                       it is flagged
--   flag_only_unmatched                the missing match is its only reason
--   canonical_ingredient_id is null    it is still unmatched
--   item is not null                   there is a wording to group by
--   fixed_at is null                   no person has fixed it
--   its latest correction is not reported_wrong
-- The last two are the lines match_ingredient_line leaves alone or leaves
-- flagged, so a line there would not leave the list after a match. A line
-- someone reported wrong needs a person to read it, so it stays in "To
-- fix" even when its only parser reason is the missing match. The latest
-- correction is found as save_recipe and match_ingredient_line find it:
-- linked to the line, or unlinked with its text.
--
-- Every flagged line is in exactly one of the two views.
--
-- All three views use security_invoker, so row-level security on
-- recipe_ingredients, parse_corrections, and attention_items applies to the
-- caller: admins and editors see rows and counts, everyone else sees none.
-- attention_summary keeps its name, its first three columns, and its
-- grants; create or replace view may add a column at the end, so it is
-- not dropped. Nothing else depends on it.

-- ---------------------------------------------------------------------
-- View: lines_to_fix
-- ---------------------------------------------------------------------

create view public.lines_to_fix
with (security_invoker = true) as
  select
    ri.id,
    ri.recipe_id,
    ri."position",
    ri.original_text,
    ri.quantity,
    ri.quantity_max,
    ri.unit,
    ri.note,
    ri.canonical_ingredient_id
  from public.recipe_ingredients as ri
  where ri.needs_review
    and not (
      ri.flag_only_unmatched
      and ri.canonical_ingredient_id is null
      and ri.item is not null
      and ri.fixed_at is null
      and coalesce((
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
      ), true)
    );

comment on view public.lines_to_fix is
  'Flagged ingredient lines that need a person to read them: every line with needs_review except the new-wording lines in unmatched_wordings. A line whose latest correction is reported_wrong is always here. Subject to the row-level security of recipe_ingredients and parse_corrections.';

-- ---------------------------------------------------------------------
-- View: unmatched_wordings
-- ---------------------------------------------------------------------

-- line_id is one of the lines, so the app can match or create on it; the
-- match then reaches the rest by their item.
create view public.unmatched_wordings
with (security_invoker = true) as
  select
    ri.item,
    count(*)::integer as lines,
    count(distinct ri.recipe_id)::integer as recipes,
    (pg_catalog.array_agg(ri.id order by ri.id))[1] as line_id
  from public.recipe_ingredients as ri
  where ri.needs_review
    and ri.flag_only_unmatched
    and ri.canonical_ingredient_id is null
    and ri.item is not null
    and ri.fixed_at is null
    and coalesce((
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
    ), true)
  group by ri.item;

comment on view public.unmatched_wordings is
  'One row per wording (recipe_ingredients.item) of flagged lines whose only reason is that the item found no canonical ingredient: no ingredient, no fixed_at, and a latest correction that is not reported_wrong. Matching any one of its lines with the wording remembered matches the rest. Subject to the row-level security of recipe_ingredients and parse_corrections.';
comment on column public.unmatched_wordings.item is
  'The wording, as the parser read it: lowercase, spaces collapsed.';
comment on column public.unmatched_wordings.lines is
  'Number of new-wording lines with this item.';
comment on column public.unmatched_wordings.recipes is
  'Number of recipes with at least one of those lines.';
comment on column public.unmatched_wordings.line_id is
  'One of those lines (the lowest id), to act on.';

-- ---------------------------------------------------------------------
-- View: attention_summary
-- ---------------------------------------------------------------------

-- The definition of 20261115070000_needs_attention.sql, with two changes:
-- the line counts read lines_to_fix instead of every flagged line, and
-- unmatched_wordings is added at the end.
create or replace view public.attention_summary
with (security_invoker = true) as
  select
    (select count(distinct l.recipe_id)
       from public.lines_to_fix as l)::integer as recipes_with_flagged_lines,
    (select count(*)
       from public.lines_to_fix as l)::integer as flagged_lines,
    (select count(*)
       from public.attention_items as ai
       where ai.resolved_at is null)::integer as open_items,
    (select count(*)
       from public.unmatched_wordings as uw)::integer as unmatched_wordings;

comment on view public.attention_summary is
  'One row of counts: recipes that have at least one line to fix, the number of lines to fix (lines_to_fix, which leaves out new wordings), the number of open attention items, and the number of new wordings (unmatched_wordings). Subject to the same row-level security as the tables it reads.';
comment on column public.attention_summary.recipes_with_flagged_lines is
  'Number of recipes with at least one line in lines_to_fix.';
comment on column public.attention_summary.flagged_lines is
  'Number of lines in lines_to_fix: flagged lines, without the new-wording lines.';
comment on column public.attention_summary.unmatched_wordings is
  'Number of rows in unmatched_wordings: wordings not in the catalog yet.';

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

-- As in 20261115070000_needs_attention.sql: no API role keeps anything but
-- select for signed-in users, and row-level security does the rest.
revoke all on table public.lines_to_fix, public.unmatched_wordings, public.attention_summary
  from public, anon, authenticated, service_role;
grant select on table public.lines_to_fix, public.unmatched_wordings, public.attention_summary
  to authenticated;
