-- Household settings, standing preferences, and expiring notes.
--
-- Household tendencies are data, not code. These three tables hold them,
-- and the planner and the AI agent read them at run time. The migration
-- ships neutral defaults only: no value here describes any household.
--
-- Only admins and editors may read or write these tables. The groceries
-- role, signed-in non-members, and anon get nothing. See docs/preferences.md.

-- ---------------------------------------------------------------------
-- Helper: a valid set of ISO weekdays
-- ---------------------------------------------------------------------

-- Check constraints cannot hold a subquery, so the "no duplicates" rule
-- lives in a function. It is pure and immutable.
create function public.is_weekday_set(days smallint[])
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select days is not null
    and days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    and cardinality(days) = (select count(distinct d) from unnest(days) as d);
$$;
comment on function public.is_weekday_set(smallint[]) is
  'True when every element is an ISO weekday number (1 = Monday to 7 = Sunday) and none repeats. An empty array is valid.';

-- A check constraint runs the function as the writing role, so the roles
-- that write the tables below need execute. anon never reaches a table.
revoke execute on function public.is_weekday_set(smallint[]) from public, anon;
grant execute on function public.is_weekday_set(smallint[]) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- household_settings: one row
-- ---------------------------------------------------------------------

create table public.household_settings (
  id boolean not null default true,
  adults integer,
  children integer,
  min_servings integer,
  active_minutes_limit integer,
  cooking_days smallint[] not null default '{}',
  planning_day smallint,
  option_count integer not null default 4,
  recency_window_days integer not null default 21,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint household_settings_pkey primary key (id),
  constraint household_settings_single_row
    check (id),
  constraint household_settings_adults_nonnegative
    check (adults >= 0),
  constraint household_settings_children_nonnegative
    check (children >= 0),
  constraint household_settings_min_servings_positive
    check (min_servings > 0),
  constraint household_settings_active_minutes_limit_positive
    check (active_minutes_limit > 0),
  constraint household_settings_cooking_days_valid
    check (public.is_weekday_set(cooking_days)),
  constraint household_settings_planning_day_range
    check (planning_day between 1 and 7),
  constraint household_settings_option_count_range
    check (option_count between 3 and 5),
  constraint household_settings_recency_window_days_positive
    check (recency_window_days > 0)
);

comment on table public.household_settings is
  'The household''s planning settings. Always exactly one row. Null means "not set", and the planner then applies no limit for that field.';
comment on column public.household_settings.id is
  'Always true. A primary key plus a check on this column allow only one row.';
comment on column public.household_settings.adults is
  'Number of adults the household cooks for. At least 0. Null when not set.';
comment on column public.household_settings.children is
  'Number of children the household cooks for. At least 0. Null when not set.';
comment on column public.household_settings.min_servings is
  'Fewest servings a recipe should make, so a cook has enough. Above 0. Null when not set.';
comment on column public.household_settings.active_minutes_limit is
  'Upper limit on hands-on minutes for a recipe to be suggested. Above 0. Null means no limit.';
comment on column public.household_settings.cooking_days is
  'ISO weekday numbers (1 = Monday to 7 = Sunday) on which the household cooks. No repeats. Empty when not set.';
comment on column public.household_settings.planning_day is
  'ISO weekday number (1 to 7) on which the household plans the week. Null when not set. A "week" for notes ends the day before it.';
comment on column public.household_settings.option_count is
  'How many choices any option list shows, from 3 to 5. Default 4.';
comment on column public.household_settings.recency_window_days is
  'Recipes cooked within this many days rank lower. Above 0. Default 21.';
comment on column public.household_settings.created_at is
  'When the row was created.';
comment on column public.household_settings.updated_at is
  'When the row was last changed. Set by a trigger.';

create trigger household_settings_set_updated_at
  before update on public.household_settings
  for each row execute function public.set_updated_at();

alter table public.household_settings enable row level security;

-- The one row, with neutral defaults. The app only ever updates it.
insert into public.household_settings (id) values (true);

-- ---------------------------------------------------------------------
-- preferences: standing rules
-- ---------------------------------------------------------------------

create type public.preference_rule_type as enum ('reduce', 'avoid_as_main');
comment on type public.preference_rule_type is
  'How a preference treats its ingredient when choosing recipes: use it less, or avoid it as the main ingredient.';

create table public.preferences (
  id uuid not null default gen_random_uuid(),
  rule_text text not null,
  canonical_ingredient_id uuid,
  rule_type public.preference_rule_type,
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint preferences_pkey primary key (id),
  constraint preferences_canonical_ingredient_id_fkey
    foreign key (canonical_ingredient_id)
    references public.canonical_ingredients (id) on delete set null,
  constraint preferences_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint preferences_rule_text_not_blank
    check (rule_text ~ '\S'),
  constraint preferences_rule_text_length
    check (char_length(rule_text) <= 500),
  constraint preferences_rule_type_needs_ingredient
    check (rule_type is null or canonical_ingredient_id is not null)
);

comment on table public.preferences is
  'Standing household preferences. They guide which recipes are suggested and never change grocery additions: the grocery list always follows a recipe''s ingredient list.';
comment on column public.preferences.id is
  'Primary key.';
comment on column public.preferences.rule_text is
  'The rule in plain words. Not blank, at most 500 characters.';
comment on column public.preferences.canonical_ingredient_id is
  'Ingredient the rule is about. Null for a rule that names no ingredient, or when the ingredient is deleted.';
comment on column public.preferences.rule_type is
  'How to treat the ingredient. Null unless canonical_ingredient_id is set. Cleared when the ingredient link is removed.';
comment on column public.preferences.active is
  'False keeps the rule but turns it off.';
comment on column public.preferences.created_by is
  'Auth user who added the rule. Defaults to the caller. Null when the user is deleted.';
comment on column public.preferences.created_at is
  'When the row was created.';
comment on column public.preferences.updated_at is
  'When the row was last changed. Set by a trigger.';

create index preferences_canonical_ingredient_id_idx
  on public.preferences (canonical_ingredient_id);

-- Removing the ingredient link must also clear the rule type, or the
-- table's check would block deleting a canonical ingredient. This fires for
-- the `on delete set null` update too, because row triggers run before
-- constraint checks. A statement that sets a different rule type while it
-- removes the ingredient is left alone, so the check still rejects it.
create function public.preferences_clear_rule_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.canonical_ingredient_id is not null
     and new.canonical_ingredient_id is null
     and new.rule_type is not distinct from old.rule_type then
    new.rule_type := null;
  end if;
  return new;
end;
$$;
comment on function public.preferences_clear_rule_type() is
  'Trigger function that clears rule_type when a preference loses its ingredient.';

revoke execute on function public.preferences_clear_rule_type()
  from public, anon, authenticated, service_role;

create trigger preferences_clear_rule_type
  before update of canonical_ingredient_id on public.preferences
  for each row execute function public.preferences_clear_rule_type();

create trigger preferences_set_updated_at
  before update on public.preferences
  for each row execute function public.set_updated_at();

alter table public.preferences enable row level security;

-- ---------------------------------------------------------------------
-- preference_notes: temporary notes
-- ---------------------------------------------------------------------

create table public.preference_notes (
  id uuid not null default gen_random_uuid(),
  note_text text not null,
  expires_on date not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint preference_notes_pkey primary key (id),
  constraint preference_notes_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint preference_notes_note_text_not_blank
    check (note_text ~ '\S'),
  constraint preference_notes_note_text_length
    check (char_length(note_text) <= 500)
);

comment on table public.preference_notes is
  'Temporary notes for planning, such as "short on time this week". A note applies through its expires_on date and is then ignored. Expired rows stay until deleted.';
comment on column public.preference_notes.id is
  'Primary key.';
comment on column public.preference_notes.note_text is
  'The note in plain words. Not blank, at most 500 characters.';
comment on column public.preference_notes.expires_on is
  'Last calendar day the note applies. The note is active while this date is today or later.';
comment on column public.preference_notes.created_by is
  'Auth user who added the note. Defaults to the caller. Null when the user is deleted.';
comment on column public.preference_notes.created_at is
  'When the row was created.';
comment on column public.preference_notes.updated_at is
  'When the row was last changed. Set by a trigger.';

create index preference_notes_expires_on_idx
  on public.preference_notes (expires_on);

create trigger preference_notes_set_updated_at
  before update on public.preference_notes
  for each row execute function public.set_updated_at();

alter table public.preference_notes enable row level security;

-- ---------------------------------------------------------------------
-- View: active notes
-- ---------------------------------------------------------------------

-- security_invoker makes the view run with the caller's rights, so the
-- row-level security on preference_notes still applies. Without it the view
-- would run as its owner and show every note to every caller. `current_date`
-- is the database's date, which is UTC on Supabase.
create view public.active_preference_notes
with (security_invoker = true) as
  select id, note_text, expires_on, created_by, created_at, updated_at
  from public.preference_notes
  where expires_on >= current_date;

comment on view public.active_preference_notes is
  'Notes that have not expired: expires_on is today or later. Subject to the same row-level security as preference_notes.';

-- ---------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------

-- Explicit grants, as in the members migration. Revoking from service_role
-- too means no API role keeps truncate. anon gets nothing.
revoke all on table
  public.household_settings,
  public.preferences,
  public.preference_notes,
  public.active_preference_notes
from anon, authenticated, service_role;

-- Settings: one fixed row. Nobody can insert or delete it through the API,
-- and the key and timestamps are not writable.
grant select on table public.household_settings to authenticated, service_role;
grant update (
  adults,
  children,
  min_servings,
  active_minutes_limit,
  cooking_days,
  planning_day,
  option_count,
  recency_window_days
) on table public.household_settings to authenticated, service_role;

-- Preferences and notes: full row access. created_by is not writable by
-- signed-in users, so it always records the caller (its default).
grant select, delete on table public.preferences to authenticated;
grant insert (rule_text, canonical_ingredient_id, rule_type, active)
  on table public.preferences to authenticated;
grant update (rule_text, canonical_ingredient_id, rule_type, active)
  on table public.preferences to authenticated;

grant select, delete on table public.preference_notes to authenticated;
grant insert (note_text, expires_on)
  on table public.preference_notes to authenticated;
grant update (note_text, expires_on)
  on table public.preference_notes to authenticated;

-- The secret key maps to service_role, which bypasses RLS.
grant select, insert, update, delete on table
  public.preferences,
  public.preference_notes
to service_role;

grant select on table public.active_preference_notes to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Policies (admin and editor)
-- ---------------------------------------------------------------------

-- The groceries role and non-members get no access to these tables.
-- `(select ...)` makes Postgres evaluate the function once per statement.
-- household_settings has no insert or delete policy: the single row is
-- created by this migration and never removed.

create policy household_settings_select_admin_editor on public.household_settings
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy household_settings_update_admin_editor on public.household_settings
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

create policy preferences_select_admin_editor on public.preferences
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy preferences_insert_admin_editor on public.preferences
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy preferences_update_admin_editor on public.preferences
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy preferences_delete_admin_editor on public.preferences
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

create policy preference_notes_select_admin_editor on public.preference_notes
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy preference_notes_insert_admin_editor on public.preference_notes
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy preference_notes_update_admin_editor on public.preference_notes
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy preference_notes_delete_admin_editor on public.preference_notes
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
