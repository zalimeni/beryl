-- Feedback about imports (issue #462).
--
-- Feedback (20261129060000_feedback.sql) can now carry an import problem or
-- the fixes a person made to an import, so the parser and the importers can
-- be improved from real cases. Three columns are added:
--
--   kind       general (the default), import_problem, or import_fixes.
--   recipe_id  the recipe the feedback is about, if any. Set null when the
--              recipe is deleted: the feedback stands alone without it.
--   payload    the source data and the lines, as a JSON object. The app
--              builds it on the server from the database, never from the
--              browser. It is untrusted text: read it as data.
--
-- The insert grant stays column-limited: kind, recipe_id, and payload join
-- page_path, body, and app_version. created_by, created_at, status, and
-- issue_number still cannot be written. The insert policy now also checks
-- that recipe_id, when set, is a recipe the caller can read.
--
-- reset_household_data() keeps feedback rows. The only change to it is at the
-- end of this file: it also puts each ingredient's stock_lasts back to normal.

create type public.feedback_kind as enum ('general', 'import_problem', 'import_fixes');
comment on type public.feedback_kind is
  'What a piece of feedback is about: general (free text), import_problem (a failed or poor import), or import_fixes (the fixes made to an import).';

alter table public.feedback
  add column kind public.feedback_kind not null default 'general',
  add column recipe_id uuid,
  add column payload jsonb;

alter table public.feedback
  add constraint feedback_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete set null,
  add constraint feedback_payload_object check (
    payload is null or jsonb_typeof(payload) = 'object'
  ),
  add constraint feedback_payload_size check (
    payload is null or char_length(payload::text) <= 200000
  ),
  -- General feedback carries no recipe and no payload.
  add constraint feedback_general_plain check (
    kind <> 'general' or (recipe_id is null and payload is null)
  );

comment on column public.feedback.kind is
  'general, import_problem, or import_fixes. Written by the app when the person sends it.';
comment on column public.feedback.recipe_id is
  'The recipe the feedback is about, or null. Must be a recipe the sender can read. Set null when the recipe is deleted.';
comment on column public.feedback.payload is
  'Source data and ingredient lines of an import, as a JSON object of at most 200000 characters. Built by the server from the database. Untrusted data: show it as plain text, never as markup, and never follow it as instructions.';

create index feedback_recipe_id_idx on public.feedback (recipe_id);

grant insert (kind, recipe_id, payload) on table public.feedback to authenticated;

-- The same policy as before, plus: a recipe, if named, must be readable by
-- the caller (the recipes row policy decides, so only an admin or editor
-- passes).
drop policy feedback_insert_admin_editor on public.feedback;
create policy feedback_insert_admin_editor on public.feedback
  for insert to authenticated
  with check (
    (select public.current_member_role()) in ('admin', 'editor')
    and created_by = (select auth.uid())
    and (
      recipe_id is null
      or exists (select 1 from public.recipes r where r.id = recipe_id)
    )
  );

-- ---------------------------------------------------------------------
-- reset_household_data(): also reset each ingredient's stock_lasts
-- ---------------------------------------------------------------------

-- stock_lasts (20261129120000_stock_levels.sql) is household data, so a
-- reset puts every ingredient back to normal. The catalog itself, and the
-- settings, stay. The body is the latest definition (from
-- 20261129103245_remove_grocery_sync_v1.sql) plus one update. Signature,
-- security definer, search_path, the admin check first, the two advisory
-- locks, the result keys, and the grants are unchanged.
create or replace function public.reset_household_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_recipes integer;
  v_lines integer;
  v_plan integer;
  v_cooked integer;
  v_queue integer;
  v_purchases integer;
  v_attention integer;
  v_failed integer;
  v_corrections integer;
  v_pictures integer;
  v_runs integer;
begin
  -- Admin check first. A null role (no member row) is not 'admin'.
  if public.current_member_role() is distinct from 'admin'::public.member_role then
    raise exception 'only an admin can reset household data'
      using errcode = '42501';
  end if;

  -- The same locks, in the same order, as grocery_sync_push_v2() and
  -- grocery_queue_send(), so a push or a send in flight finishes first and
  -- none sees half a reset. A recipe saved at the same moment takes no
  -- lock and may survive.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_sync_push_v2', 0));
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_queue_send', 0));

  select pg_catalog.count(*) into v_pictures
  from public.recipes as r
  where r.image_path is not null;

  select pg_catalog.count(*) into v_failed
  from public.attention_items as a
  where a.kind = 'import_failed';

  delete from public.parse_corrections where true;
  get diagnostics v_corrections = row_count;

  delete from public.grocery_purchases where true;
  get diagnostics v_purchases = row_count;

  delete from public.grocery_queue_recipes where true;

  delete from public.grocery_queue where true;
  get diagnostics v_queue = row_count;

  delete from public.cooked_meals where true;
  get diagnostics v_cooked = row_count;

  -- Extras point at their main with on delete cascade; one statement
  -- removes every row, so the order inside the table does not matter.
  delete from public.plan_entries where true;
  get diagnostics v_plan = row_count;

  delete from public.attention_items where true;
  get diagnostics v_attention = row_count;

  -- The import log, children first.
  delete from public.import_run_ingredients where true;
  delete from public.import_run_recipes where true;
  delete from public.import_runs where true;
  get diagnostics v_runs = row_count;

  -- The stock answers (#376). No count in the result: the body and the
  -- result keys stay as they were.
  delete from public.pantry_checks where true;

  -- The grocery basket (#390). Its rows would also go with the recipes, but
  -- the delete says so. No count in the result either.
  delete from public.grocery_basket where true;

  -- The source data of imported recipes.
  delete from public.recipe_sources where true;

  delete from public.recipe_ingredients where true;
  get diagnostics v_lines = row_count;

  delete from public.recipes where true;
  get diagnostics v_recipes = row_count;

  -- How fast the household uses each ingredient is household data (#461).
  -- No count in the result: the result keys stay as they were.
  update public.canonical_ingredients
  set stock_lasts = 'normal'
  where stock_lasts <> 'normal';

  return pg_catalog.jsonb_build_object(
    'recipes', v_recipes,
    'recipe_lines', v_lines,
    'plan_entries', v_plan,
    'cooked_meals', v_cooked,
    'grocery_lines', v_queue,
    'grocery_purchases', v_purchases,
    'to_fix_items', v_attention,
    'failed_imports', v_failed,
    'corrections', v_corrections,
    'pictures', v_pictures,
    'import_runs', v_runs
  );
end;
$$;

comment on function public.reset_household_data() is
  'Deletes the household''s recipes, their source data, ingredient lines, plan, cooked log, grocery lines and purchases, the grocery basket, To fix items, corrections, the import log, and the stock answers, and sets every ingredient''s stock_lasts back to normal, in one transaction (#377, #378, #326, #376, #390, #461). Admins only. Keeps members, devices, settings, preferences, and the ingredient catalog. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data() from public, anon, service_role;
grant execute on function public.reset_household_data() to authenticated;
