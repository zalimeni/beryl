-- Search the recipe list by more than the title.
--
-- recipe_list gains a search_text column: the title, source name, notes,
-- and the original text of every ingredient line, joined by spaces and
-- lowercased. The list filters on it with one ilike per word. It is not
-- shown. The view stays security_invoker, so row-level security on
-- recipes and recipe_ingredients still applies, and a line the caller
-- cannot read adds nothing to the text.
--
-- The new column goes last, so create or replace view keeps the existing
-- columns. No index: see #73.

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
    ) as search_text
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when any ingredient line of the recipe has needs_review set.';
comment on column public.recipe_list.search_text is
  'Lowercase title, source name, notes, and ingredient lines, joined by spaces. For search only.';

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------

-- Explicit grants, as in the earlier migrations. anon gets nothing.
revoke all on table public.recipe_list from anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;
