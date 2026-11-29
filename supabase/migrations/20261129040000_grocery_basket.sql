-- The grocery basket (issue #390).
--
-- "Add to groceries" (a recipe page) and "Add the week to groceries" (Plan)
-- no longer open the review step at once. They put the recipe in a basket,
-- so a person can keep planning and send once at the end. The basket is per
-- household, so both phones see it. "Review and send" opens the review step
-- with every recipe in the basket. "Send now" sends with the review defaults.
-- A recipe leaves the basket when its lines are sent (grocery_basket_send
-- deletes the rows in the same transaction as the send) or when a person
-- takes it out.
--
-- One row for each recipe: adding a recipe that is already in the basket
-- replaces its batch, so the same recipe is never counted twice. The batch
-- is one of 0.5, 1, 2, 3, 4, the same as plan_entries.batch (#381).
-- Deleting a recipe takes it out of the basket (on delete cascade).
--
-- Access: admins and editors (the roles that see the Groceries tab) read,
-- add, change the batch of, and remove entries. The API roles hold nothing
-- by default in public, so every grant is explicit. service_role holds no
-- table right. Two functions are added: grocery_basket_cap (a trigger that
-- holds the basket to 50 recipes) and grocery_basket_send (claims the rows
-- and sends in one transaction, so a basket is sent once).

-- ---------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------

create table public.grocery_basket (
  id uuid not null default gen_random_uuid(),
  recipe_id uuid not null,
  batch numeric not null default 1,
  added_at timestamptz not null default now(),
  added_by uuid default auth.uid(),
  constraint grocery_basket_pkey primary key (id),
  constraint grocery_basket_recipe_id_key unique (recipe_id),
  constraint grocery_basket_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete cascade,
  constraint grocery_basket_added_by_fkey
    foreign key (added_by) references auth.users (id) on delete set null,
  constraint grocery_basket_batch_allowed check (batch in (0.5, 1, 2, 3, 4))
);
comment on table public.grocery_basket is
  'Recipes added to groceries and not yet sent, one row for each recipe. Removed when the recipe''s lines are sent, or taken out by a person. Shared by the household.';
comment on column public.grocery_basket.batch is
  'How many times the recipe is made: 0.5, 1, 2, 3, or 4. The same values as plan_entries.batch.';
comment on column public.grocery_basket.added_at is
  'When the recipe was first added. Adding it again changes only its batch. Set by the database; no API role may write it.';
comment on column public.grocery_basket.added_by is
  'The member who added it. Set by the database to the caller. Null when that member is gone.';

create index grocery_basket_added_by_idx on public.grocery_basket (added_by);

-- ---------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------

alter table public.grocery_basket enable row level security;

revoke all on table public.grocery_basket from anon, authenticated, service_role;
grant select, delete on table public.grocery_basket to authenticated;
-- Adding a recipe that is already in the basket is an upsert, which sets
-- every column it sends. So update covers recipe_id as well as batch. id,
-- added_at, and added_by are never writable.
grant insert (recipe_id, batch) on table public.grocery_basket to authenticated;
grant update (recipe_id, batch) on table public.grocery_basket to authenticated;

create policy grocery_basket_select_admin_editor on public.grocery_basket
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy grocery_basket_insert_admin_editor on public.grocery_basket
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy grocery_basket_update_admin_editor on public.grocery_basket
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy grocery_basket_delete_admin_editor on public.grocery_basket
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- ---------------------------------------------------------------------
-- The cap: at most 50 recipes
-- ---------------------------------------------------------------------

-- 50 is the most that the review takes (SEND_RECIPES_LIMIT). The app checks
-- first; this makes the limit hold for any caller. A row that only changes
-- the batch of a recipe already in the basket (an upsert) is not a new
-- recipe, so it passes. The advisory lock keeps two inserts at the same
-- moment from both passing. Security invoker: members see every row.
create function public.grocery_basket_cap()
returns trigger
language plpgsql
volatile
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_basket_cap', 0));
  if exists (select 1 from public.grocery_basket as b where b.recipe_id = new.recipe_id) then
    return new;
  end if;
  if (select pg_catalog.count(*) from public.grocery_basket) >= 50 then
    raise exception 'The basket is full. Review and send it first.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.grocery_basket_cap() from public, anon, authenticated, service_role;

create trigger grocery_basket_cap
  before insert on public.grocery_basket
  for each row execute function public.grocery_basket_cap();

-- ---------------------------------------------------------------------
-- grocery_basket_send: claim the basket rows and send, in one transaction
-- ---------------------------------------------------------------------

-- Two phones that send the same basket must not both send it. The caller
-- passes the id and batch of each basket row it reviewed. The function
-- deletes exactly those rows, and refuses if any is gone (another phone sent
-- it, or took it out) or has a new batch (the recipe was added again at
-- another batch since the page loaded). Only then does it call
-- grocery_queue_send in the same transaction, so a failed send puts the rows
-- back (rollback) and a second send of the same rows queues nothing.
--
-- Security invoker, on purpose: the delete runs under the caller's row-level
-- security (admins and editors only; anyone else deletes nothing and is
-- refused), and grocery_queue_send, which is security definer and checks the
-- member itself, is granted to authenticated. The function needs no right of
-- its own. It takes the same advisory lock as grocery_queue_send and
-- reset_household_data first, so lock order is the same everywhere.
create function public.grocery_basket_send(
  p_lines jsonb,
  p_basket_ids uuid[],
  p_basket_batches numeric[]
)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_claimed integer;
begin
  if p_basket_ids is null
     or p_basket_batches is null
     or pg_catalog.cardinality(p_basket_ids) = 0
     or pg_catalog.cardinality(p_basket_ids) > 50
     or pg_catalog.cardinality(p_basket_ids) <> pg_catalog.cardinality(p_basket_batches) then
    raise exception 'The basket rows are not valid.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_queue_send', 0));

  delete from public.grocery_basket as b
  using unnest(p_basket_ids, p_basket_batches) as t(id, batch)
  where b.id = t.id and b.batch = t.batch;
  get diagnostics v_claimed = row_count;

  if v_claimed <> pg_catalog.cardinality(p_basket_ids) then
    raise exception 'The basket changed. Sent from another phone. Reload the page.'
      using errcode = 'P0001';
  end if;

  return public.grocery_queue_send(p_lines);
end;
$$;

comment on function public.grocery_basket_send(jsonb, uuid[], numeric[]) is
  'Deletes the given basket rows (id and batch must match) and calls grocery_queue_send in the same transaction. Raises P0001 when any row is gone or changed, so a basket is sent once. Security invoker.';

revoke execute on function public.grocery_basket_send(jsonb, uuid[], numeric[])
  from public, anon, service_role;
grant execute on function public.grocery_basket_send(jsonb, uuid[], numeric[]) to authenticated;

-- ---------------------------------------------------------------------
-- reset_household_data: also delete the basket
-- ---------------------------------------------------------------------

-- The definition of 20261126150000_pantry_checks.sql, unchanged except for
-- one delete of grocery_basket (and its comment). Signature, security
-- definer, search_path, the admin check first, the two advisory locks, the
-- result, and the grants are as in that migration.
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

  -- The grocery basket (#390). Its rows would also go with the recipes, but
  -- the delete says so. No count in the result either.
  delete from public.grocery_basket where true;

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
  'Deletes the household''s recipes, their source data, ingredient lines, plan, cooked log, grocery lines and purchases, the grocery basket, To fix items, corrections, the import log, and the stock answers, in one transaction (#377, #378, #326, #376, #390). Admins only. Keeps members, devices, settings, preferences, and the ingredient catalog. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data() from public, anon, service_role;
grant execute on function public.reset_household_data() to authenticated;
