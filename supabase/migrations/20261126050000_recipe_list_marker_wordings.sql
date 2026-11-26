-- The recipe list marker and the To fix badge count every flagged line.
--
-- 20261121120000_recipe_list_marker.sql made recipe_list.needs_review true
-- only for a recipe with a line in lines_to_fix. A line whose only flag is
-- a missing catalog match (a new wording) was left out, so the recipe page
-- showed "Check:" on that line but the recipe list showed no marker (#386).
--
-- New rule, one for the marker and the badge: a recipe needs a check when
-- it has at least one flagged line (recipe_ingredients.needs_review),
-- whether the line is a line to fix or a new wording.
--
-- 1. recipe_list.needs_review is true for any flagged line. A new column,
--    unmatched_only, at the end, is true when every flagged line is only a
--    new wording (none is in lines_to_fix), so the list can say which.
-- 2. attention_summary.recipes_with_flagged_lines counts recipes with any
--    flagged line, the same recipes as the marker. flagged_lines still
--    counts lines_to_fix, and a new last column,
--    recipes_with_lines_to_fix, counts the recipes of those lines, so the
--    sentence "N lines in M recipes" keeps its meaning.
--
-- Both are the views of 20261122220000_recipe_images.sql and
-- 20261116220000_new_ingredient_wordings.sql with the changes above;
-- create or replace view keeps the existing columns in order. Both stay
-- security_invoker, so row-level security applies to the caller. No new
-- function is made.

-- ---------------------------------------------------------------------
-- View: recipe_list
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- View: attention_summary
-- ---------------------------------------------------------------------

create or replace view public.attention_summary
with (security_invoker = true) as
  select
    (select count(distinct fl.recipe_id)
       from public.recipe_ingredients as fl
       where fl.needs_review)::integer as recipes_with_flagged_lines,
    (select count(*)
       from public.lines_to_fix as l)::integer as flagged_lines,
    (select count(*)
       from public.attention_items as ai
       where ai.resolved_at is null)::integer as open_items,
    (select count(*)
       from public.unmatched_wordings as uw)::integer as unmatched_wordings,
    (select count(distinct l.recipe_id)
       from public.lines_to_fix as l)::integer as recipes_with_lines_to_fix;

comment on view public.attention_summary is
  'One row of counts: recipes that have at least one flagged line, the number of lines to fix (lines_to_fix, which leaves out new wordings), the number of open attention items, the number of new wordings (unmatched_wordings), and the recipes that have a line to fix. Subject to the same row-level security as the tables it reads.';
comment on column public.attention_summary.recipes_with_flagged_lines is
  'Number of recipes with at least one flagged line (recipe_ingredients.needs_review), a line to fix or a new wording. The same recipes as recipe_list.needs_review.';
comment on column public.attention_summary.flagged_lines is
  'Number of lines in lines_to_fix: flagged lines, without the new-wording lines.';
comment on column public.attention_summary.unmatched_wordings is
  'Number of rows in unmatched_wordings: wordings not in the catalog yet.';
comment on column public.attention_summary.recipes_with_lines_to_fix is
  'Number of recipes with at least one line in lines_to_fix.';

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

-- create or replace keeps the grants, and they are stated again so this
-- file stands alone. anon and service_role get nothing.
revoke all on table public.recipe_list, public.attention_summary
  from public, anon, authenticated, service_role;
grant select on table public.recipe_list, public.attention_summary
  to authenticated;
