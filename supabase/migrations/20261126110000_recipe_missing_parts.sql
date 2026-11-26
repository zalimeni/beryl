-- Flag recipes with no ingredients or no method (#401).
--
-- Owner request: a recipe with no ingredients, or no method steps, should
-- not look complete.
--
-- What counts as missing:
--   * ingredients: the recipe has no line in recipe_ingredients whose
--     original_text has something other than white space.
--   * steps: recipes.steps has no element with something other than white
--     space. An empty array, an array of blank strings, and null elements
--     all count as no steps (steps itself is not null).
--
-- One rule for the list marker and the To fix badge: a recipe needs a
-- check when it has a flagged ingredient line (the rule of
-- 20261126050000_recipe_list_marker_wordings.sql) or is missing a part.
--
-- 1. recipe_list gets missing_ingredients and missing_steps at the end,
--    and needs_review is also true for a recipe missing a part.
--    unmatched_only still describes the flagged lines only. A recipe
--    missing both parts is hidden from the recipe list, search, the plan
--    picker and connector search by the readers (the filter
--    VISIBLE_RECIPES_OR in packages/core/src/recipes/search.ts), not by
--    this view, because To fix reads those recipes from it.
-- 2. attention_summary gets two columns at the end. recipes_missing_parts
--    counts recipes missing either part (the To fix section).
--    recipes_needing_check counts recipes with a flagged line or a missing
--    part, once each; the badge shows it plus the open items.
--
-- Both are the views of 20261126100000_drop_recipe_rating.sql and
-- 20261126050000_recipe_list_marker_wordings.sql with the changes above;
-- create or replace view keeps the existing columns in order. Both stay
-- security_invoker, so row-level security applies to the caller. No
-- function is made, so no function grant is needed.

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
    rec.active_minutes,
    rec.unattended_minutes,
    rec.reviewed_at,
    rec.updated_at,
    (
      exists (
        select 1
        from public.recipe_ingredients as fl
        where fl.recipe_id = rec.id
          and fl.needs_review
      )
      or not exists (
        select 1
        from public.recipe_ingredients as il
        where il.recipe_id = rec.id
          and pg_catalog.btrim(il.original_text) <> ''
      )
      or not exists (
        select 1
        from pg_catalog.unnest(rec.steps) as st(step)
        where pg_catalog.btrim(st.step) <> ''
      )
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
    ) as unmatched_only,
    not exists (
      select 1
      from public.recipe_ingredients as il
      where il.recipe_id = rec.id
        and pg_catalog.btrim(il.original_text) <> ''
    ) as missing_ingredients,
    not exists (
      select 1
      from pg_catalog.unnest(rec.steps) as st(step)
      where pg_catalog.btrim(st.step) <> ''
    ) as missing_steps
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when the recipe has at least one flagged ingredient line (recipe_ingredients.needs_review), a line to fix or a new wording, or is missing ingredients or steps (missing_ingredients, missing_steps). The same rule as the To fix badge (attention_summary.recipes_needing_check).';
comment on column public.recipe_list.search_text is
  'Lowercase title, source name, notes, and ingredient lines, joined by spaces. For search only.';
comment on column public.recipe_list.tags is
  'The recipe''s tags. The list filters with tags @> array[tag].';
comment on column public.recipe_list.courses is
  'The recipe''s courses. The list filters with courses @> array[course].';
comment on column public.recipe_list.image_path is
  'Path of the recipe picture in the recipe-images bucket, or null. The list shows the thumbnail beside it.';
comment on column public.recipe_list.unmatched_only is
  'True when the recipe has flagged lines and every one is only a new wording (none is in lines_to_fix). False when any line needs a person to read it, and false when no line is flagged. Read it with needs_review. It does not look at missing parts.';
comment on column public.recipe_list.missing_ingredients is
  'True when the recipe has no ingredient line with text (none, or only blank lines).';
comment on column public.recipe_list.missing_steps is
  'True when the recipe has no step with text (an empty list, or only blank steps). A recipe with both missing_ingredients and missing_steps is left out of the list, search, the plan picker and connector search by the readers, and shows in To fix.';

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
       from public.lines_to_fix as l)::integer as recipes_with_lines_to_fix,
    (select count(*)
       from public.recipe_list as rl
       where rl.missing_ingredients or rl.missing_steps)::integer as recipes_missing_parts,
    (select count(*)
       from public.recipe_list as rl
       where rl.needs_review)::integer as recipes_needing_check;

comment on view public.attention_summary is
  'One row of counts: recipes that have at least one flagged line, the number of lines to fix (lines_to_fix, which leaves out new wordings), the number of open attention items, the number of new wordings (unmatched_wordings), the recipes that have a line to fix, the recipes missing ingredients or steps, and the recipes that need a check for any reason. Subject to the same row-level security as the tables it reads.';
comment on column public.attention_summary.recipes_with_flagged_lines is
  'Number of recipes with at least one flagged line (recipe_ingredients.needs_review), a line to fix or a new wording.';
comment on column public.attention_summary.flagged_lines is
  'Number of lines in lines_to_fix: flagged lines, without the new-wording lines.';
comment on column public.attention_summary.unmatched_wordings is
  'Number of rows in unmatched_wordings: wordings not in the catalog yet.';
comment on column public.attention_summary.recipes_with_lines_to_fix is
  'Number of recipes with at least one line in lines_to_fix.';
comment on column public.attention_summary.recipes_missing_parts is
  'Number of recipes with missing_ingredients or missing_steps (recipe_list). The recipes in the To fix section "Recipes with no ingredients or method".';
comment on column public.attention_summary.recipes_needing_check is
  'Number of recipes with recipe_list.needs_review: a flagged line, or a missing part. Each recipe counts once. The same recipes as the list marker. The To fix badge is this plus open_items.';

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

-- create or replace keeps the grants, and they are stated again so this
-- file stands alone. anon and service_role get nothing.
revoke all on table public.recipe_list, public.attention_summary
  from public, anon, authenticated, service_role;
grant select on table public.recipe_list, public.attention_summary
  to authenticated;
