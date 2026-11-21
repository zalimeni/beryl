-- The recipe list marker follows the same rule as the Import badge.
--
-- recipe_list.needs_review was true for any flagged ingredient line. The
-- badge (attention_summary) counts only lines_to_fix, which leaves out new
-- wordings: lines whose only flag is a missing catalog match (#129). So a
-- recipe with only new wordings showed the marker, but the badge did not
-- count it, and the "To fix" list did not show it.
--
-- Rule: a recipe needs review when it has at least one line in lines_to_fix.
-- The marker and attention_summary.recipes_with_flagged_lines now count the
-- same recipes. lines_to_fix keeps a line someone reported wrong, so that
-- line still shows the marker.
--
-- This is the view of 20261117010000_recipe_tags.sql with only the
-- needs_review expression changed. create or replace view keeps the column
-- list. The view stays security_invoker. lines_to_fix is also
-- security_invoker, so row-level security applies to the caller twice over:
-- only admins and editors see flagged lines through it.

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
    rec.tags
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when the recipe has at least one line in lines_to_fix: a flagged line that is not a new wording. The same rule as the Import badge.';
comment on column public.recipe_list.search_text is
  'Lowercase title, source name, notes, and ingredient lines, joined by spaces. For search only.';
comment on column public.recipe_list.tags is
  'The recipe''s tags. The list filters with tags @> array[tag].';

-- create or replace keeps the grants, and they are stated again so this file
-- stands alone. anon gets nothing.
revoke all on table public.recipe_list from anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;
