-- Cooked log: meals the household actually cooked (issue #24).
--
-- One row per meal cooked on a day. A row is only ever written when a
-- person says the meal was cooked. Nothing here is filled in from the
-- plan automatically, so the log reflects what was eaten.
--
-- A cooked meal may come from the plan (plan_entry_id set) or be
-- unplanned (plan_entry_id null). Comparing the two tables for a week
-- gives plan versus actual.
--
-- Admins and editors read and write the log. The groceries role and
-- non-members get nothing, the same as plan_entries.

create table public.cooked_meals (
  id uuid not null default gen_random_uuid(),
  cooked_on date not null default public.household_today(),
  recipe_id uuid not null,
  plan_entry_id uuid,
  created_at timestamptz not null default now(),
  constraint cooked_meals_pkey primary key (id),
  -- Deleting a recipe removes its history too. Recipes are retired, not
  -- deleted, in normal use; a delete is a deliberate purge. A cooked row
  -- with no recipe would show nothing and skew "last cooked" for nobody.
  constraint cooked_meals_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete cascade,
  -- Taking a meal off the plan keeps the record that it was cooked. It
  -- then counts as unplanned.
  constraint cooked_meals_plan_entry_id_fkey
    foreign key (plan_entry_id) references public.plan_entries (id) on delete set null,
  -- A planned meal is cooked once. Nulls (unplanned meals) do not clash.
  constraint cooked_meals_plan_entry_id_key unique (plan_entry_id),
  constraint cooked_meals_cooked_on_range
    check (cooked_on between date '2000-01-01' and date '2199-12-31')
);

comment on table public.cooked_meals is
  'The cooked log: one row per meal the household cooked. Written only when a person marks a meal cooked, never from the plan automatically.';
comment on column public.cooked_meals.cooked_on is
  'The household calendar date the meal was cooked. Defaults to household_today().';
comment on column public.cooked_meals.recipe_id is
  'The recipe cooked. Deleting the recipe removes its cooked history.';
comment on column public.cooked_meals.plan_entry_id is
  'The planned meal this cooks, or null for an unplanned meal. Removing the planned meal sets this to null.';

create index cooked_meals_cooked_on_idx on public.cooked_meals (cooked_on);
create index cooked_meals_recipe_id_cooked_on_idx on public.cooked_meals (recipe_id, cooked_on);

alter table public.cooked_meals enable row level security;

-- Explicit grants. anon gets nothing. Only the day, recipe, and plan link
-- are writable on insert. There is no update: a wrong entry is deleted and
-- logged again.
revoke all on table public.cooked_meals from anon, authenticated, service_role;
grant select, delete on table public.cooked_meals to authenticated;
grant insert (cooked_on, recipe_id, plan_entry_id) on table public.cooked_meals to authenticated;
grant select, insert, update, delete on table public.cooked_meals to service_role;

-- `(select ...)` makes Postgres evaluate the function once per statement.
create policy cooked_meals_select_admin_editor on public.cooked_meals
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy cooked_meals_insert_admin_editor on public.cooked_meals
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy cooked_meals_delete_admin_editor on public.cooked_meals
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- Cook count and last cooked date per recipe, for the recipe page and for
-- ranking options by recency (#25). security_invoker: the view reads
-- cooked_meals with the caller's rights, so its row-level security applies.
-- Recipes never cooked have no row.
create view public.recipe_cook_stats
with (security_invoker = true) as
select
  recipe_id,
  count(*)::integer as cook_count,
  max(cooked_on) as last_cooked_on
from public.cooked_meals
group by recipe_id;

comment on view public.recipe_cook_stats is
  'Per recipe: how many times it was cooked and the last date. Runs as the caller (security_invoker), so only admins and editors see rows. Recipes never cooked have no row.';

revoke all on table public.recipe_cook_stats from anon, authenticated, service_role;
grant select on table public.recipe_cook_stats to authenticated, service_role;
