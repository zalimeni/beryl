-- Add created_at and source_kind to recipe_list (#514).
--
-- The recipe list sorts by the date a recipe was added and filters by where
-- it came from. The view had neither column. Both go at the end, so
-- create or replace view keeps the existing columns in order. It stays
-- security_invoker, so row-level security applies to the caller. No
-- function is made, so no function grant is needed.
--
-- source_kind, first match wins:
--   1. recipes' recipe_sources row: link, paprika, instagram, or shared.
--   2. the import run that created the recipe (import_run_recipes with
--      kind = 'created', then import_runs.source). Same four values.
--   3. recipes.source_url is set and not blank: link.
--   4. none of these: null, a recipe added by hand.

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
    ) as missing_steps,
    rec.created_at,
    coalesce(
      (
        select rs.source_kind
        from public.recipe_sources as rs
        where rs.recipe_id = rec.id
      ),
      (
        select ir.source
        from public.import_run_recipes as irr
        join public.import_runs as ir on ir.id = irr.run_id
        where irr.recipe_id = rec.id
          and irr.kind = 'created'
      ),
      case
        when pg_catalog.btrim(coalesce(rec.source_url, '')) <> '' then 'link'
      end
    ) as source_kind
  from public.recipes as rec;

revoke all on table public.recipe_list
  from public, anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.created_at is
  'When the recipe was added. For an import this is the import date. The list sorts by it.';
comment on column public.recipe_list.source_kind is
  'Where the recipe came from: link, paprika, instagram, or shared, or null for a recipe added by hand. From its recipe_sources row, else the import run that created it, else link when source_url is set. The list filters on it.';
