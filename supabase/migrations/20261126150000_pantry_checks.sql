-- Weekly stock check in the grocery review (issue #376).
--
-- "Have it" in the review cannot be permanent: things run out. The review
-- now asks about each pantry item (and any item marked "Have it") once
-- every N days, and remembers the last answer until then.
--
-- A table, not a column on canonical_ingredients, for four reasons:
--
-- - History. Each answer is a row, so the later per-ingredient interval
--   (salt every few months, milk every week) and "what do we run out of"
--   can be worked out from data. A column keeps only the last answer.
-- - Who and when. Each answer carries its own member and time.
-- - Writes. An answer must not need the update right on the catalog, which
--   also holds kinds and names. Here an admin or editor may only insert a
--   new answer; nobody edits or deletes one.
-- - The catalog stays a catalog.
--
-- The last answer for an ingredient is its newest row. The interval is a
-- household setting, stock_check_days, default 7. Whether an answer is
-- still fresh is decided in code (packages/core, stock-check.ts) in the
-- household's time zone, so the database stores no "expires" value.

-- ---------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------

create table public.pantry_checks (
  id uuid not null default gen_random_uuid(),
  canonical_ingredient_id uuid not null,
  have boolean not null,
  checked_at timestamptz not null default now(),
  checked_by uuid default auth.uid(),
  constraint pantry_checks_pkey primary key (id),
  -- The answers go with the ingredient: deleting a catalog entry (import
  -- undo does) must not be blocked by its stock answers.
  constraint pantry_checks_canonical_ingredient_id_fkey
    foreign key (canonical_ingredient_id)
    references public.canonical_ingredients (id) on delete cascade,
  constraint pantry_checks_checked_by_fkey
    foreign key (checked_by) references auth.users (id) on delete set null
);
comment on table public.pantry_checks is
  'One row per stock answer in the grocery review: "Have it" (have = true) or "Need it" (false). The newest row for an ingredient is its current answer. Insert only.';
comment on column public.pantry_checks.have is
  'True for "Have it", false for "Need it".';
comment on column public.pantry_checks.checked_at is
  'When the answer was given. Set by the database; no API role may write it.';
comment on column public.pantry_checks.checked_by is
  'The member who answered. Set by the database to the caller. Null when that member is gone.';

-- The review reads the newest answers for the ingredients on the page.
create index pantry_checks_ingredient_checked_at_idx
  on public.pantry_checks (canonical_ingredient_id, checked_at desc);
create index pantry_checks_checked_by_idx on public.pantry_checks (checked_by);

-- ---------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------

alter table public.pantry_checks enable row level security;

revoke all on table public.pantry_checks from anon, authenticated, service_role;
-- Members read. Admins and editors insert the two columns that a person
-- decides. id, checked_at, and checked_by take their defaults, so an answer
-- always records the caller and now. There is no update or delete right:
-- an answer is never edited, and a wrong one is answered over.
grant select on table public.pantry_checks to authenticated;
grant insert (canonical_ingredient_id, have) on table public.pantry_checks to authenticated;

-- The groceries role is gone, so a member is an admin or an editor.
create policy pantry_checks_select_admin_editor on public.pantry_checks
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy pantry_checks_insert_admin_editor on public.pantry_checks
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- ---------------------------------------------------------------------
-- Household setting: how often to ask
-- ---------------------------------------------------------------------

alter table public.household_settings
  add column stock_check_days integer not null default 7,
  add constraint household_settings_stock_check_days_range
    check (stock_check_days between 1 and 90);

comment on column public.household_settings.stock_check_days is
  'Ask about stock every this many days (1 to 90, default 7). A stock answer given this many calendar days ago, or more, is asked again.';

-- Same shape as the other settings columns: the one row exists, nobody
-- inserts or deletes it, and admins and editors update it (the existing
-- policy). service_role holds no table right.
grant update (stock_check_days) on table public.household_settings to authenticated;

-- ---------------------------------------------------------------------
-- reset_household_data: also delete the stock answers
-- ---------------------------------------------------------------------

-- The definition of 20261126140000_recipe_sources.sql, unchanged except for
-- one delete of pantry_checks. The answers describe the household's larder,
-- which a reset clears along with the recipes. The catalog stays. Signature,
-- security definer, search_path, the admin check first, the two advisory
-- locks, the result, and the grants are as in that migration.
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
  v_mirror integer;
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

  delete from public.grocery_list_items where true;
  get diagnostics v_mirror = row_count;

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

  -- The source data of imported recipes.
  delete from public.recipe_sources where true;

  delete from public.recipe_ingredients where true;
  get diagnostics v_lines = row_count;

  delete from public.recipes where true;
  get diagnostics v_recipes = row_count;

  return pg_catalog.jsonb_build_object(
    'recipes', v_recipes,
    'recipe_lines', v_lines,
    'plan_entries', v_plan,
    'cooked_meals', v_cooked,
    'grocery_lines', v_queue,
    'grocery_purchases', v_purchases,
    'grocery_mirror_items', v_mirror,
    'to_fix_items', v_attention,
    'failed_imports', v_failed,
    'corrections', v_corrections,
    'pictures', v_pictures,
    'import_runs', v_runs
  );
end;
$$;

comment on function public.reset_household_data() is
  'Deletes the household''s recipes, their source data, ingredient lines, plan, cooked log, grocery lines and purchases, To fix items, corrections, the import log, and the stock answers, in one transaction (#377, #378, #326, #376). Admins only. Keeps members, devices, settings, preferences, and the ingredient catalog. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data() from public, anon, service_role;
grant execute on function public.reset_household_data() to authenticated;
