-- Meal plan: recipes placed on days (issue #23).
--
-- One row per meal on a day. A day can hold more than one meal, for example
-- a prep session and a weeknight meal. Swapping a meal changes the recipe on
-- its row, so the rest of the plan is left alone.
--
-- Cooked meals are not recorded here. That is a separate log (#24), so a
-- plan row never claims a meal was eaten.
--
-- Admins and editors read and write the plan. The groceries role and
-- non-members get nothing, the same as the recipe tables.

create type public.plan_slot as enum ('prep_session', 'weeknight_meal', 'leftovers');
comment on type public.plan_slot is
  'What kind of meal a plan entry is: a prep session (cook ahead), a weeknight meal, or leftovers.';

create table public.plan_entries (
  id uuid not null default gen_random_uuid(),
  planned_on date not null,
  slot public.plan_slot not null default 'weeknight_meal',
  recipe_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plan_entries_pkey primary key (id),
  constraint plan_entries_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete cascade,
  -- The same recipe twice in the same slot on the same day is a mistake.
  -- The index also serves the week query, which filters on planned_on.
  constraint plan_entries_day_slot_recipe_key unique (planned_on, slot, recipe_id),
  constraint plan_entries_planned_on_range
    check (planned_on between date '2000-01-01' and date '2199-12-31')
);

comment on table public.plan_entries is
  'The meal plan: one row per meal planned on a day. Several meals may share a day. Planned is not cooked: cooked meals live in their own log.';
comment on column public.plan_entries.planned_on is
  'The household calendar date the meal is planned for.';
comment on column public.plan_entries.slot is
  'What kind of meal this is. See the plan_slot type.';
comment on column public.plan_entries.recipe_id is
  'The planned recipe. Deleting the recipe removes it from the plan.';

create index plan_entries_recipe_id_idx on public.plan_entries (recipe_id);

create trigger plan_entries_set_updated_at
  before update on public.plan_entries
  for each row execute function public.set_updated_at();

alter table public.plan_entries enable row level security;

-- Explicit grants, as in the earlier migrations. anon gets nothing. Only
-- the day, slot, and recipe are writable, so the key and the timestamps
-- stay as the database set them.
revoke all on table public.plan_entries from anon, authenticated, service_role;
grant select, delete on table public.plan_entries to authenticated;
grant insert (planned_on, slot, recipe_id) on table public.plan_entries to authenticated;
grant update (planned_on, slot, recipe_id) on table public.plan_entries to authenticated;
grant select, insert, update, delete on table public.plan_entries to service_role;

-- `(select ...)` makes Postgres evaluate the function once per statement.
create policy plan_entries_select_admin_editor on public.plan_entries
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy plan_entries_insert_admin_editor on public.plan_entries
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy plan_entries_update_admin_editor on public.plan_entries
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy plan_entries_delete_admin_editor on public.plan_entries
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
