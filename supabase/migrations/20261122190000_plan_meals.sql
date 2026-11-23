-- Plan a meal as a main plus extras (issue #307).
--
-- A planned meal is one main with any number of extras: sides, a dessert,
-- or any other course. The extras are rows of plan_entries too, tied to the
-- main's row by plan_entries.meal_id. A row with a null meal_id is a main
-- (every existing row stays valid as one). A row with a meal_id is an extra.
--
-- Rules the database holds:
--
-- 1. Extras go with their main: deleting the main deletes its extras
--    (on delete cascade).
-- 2. An extra hangs from a main, never from another extra, and a main that
--    has extras cannot be made an extra. Both come from one foreign key
--    on (id, is_extra), see below.
-- 3. An extra is planned on the same day and in the same slot as its main.
--
-- No function and no new table, so there is no new execute grant. The table
-- keeps its policies (admin and editor write, every member reads: see
-- 20261118120000_meal_plan.sql and docs/auth.md). Only the column grant on
-- insert changes, to let meal_id be set.

alter table public.plan_entries
  add column meal_id uuid,
  -- True for an extra. Stored, so a foreign key can use it.
  add column is_extra boolean
    generated always as (meal_id is not null) stored,
  -- What an extra requires of its main: that the main is not an extra. It is
  -- false for an extra and null for a main, so a main has no foreign key to
  -- check. It exists only so the foreign key below can name a constant.
  add column main_is_extra boolean
    generated always as (case when meal_id is not null then false end) stored;

-- The target of the foreign key must be unique.
alter table public.plan_entries
  add constraint plan_entries_meal_target_key
    unique (id, is_extra, planned_on, slot);

-- Matching is by (meal_id, false, planned_on, slot) against a row that is
-- itself not an extra (is_extra = false). A main (meal_id null) is skipped
-- by the foreign key (match simple). Because the target must have
-- is_extra = false:
--   * an extra cannot point at an extra (rule 2),
--   * a row cannot point at itself (it would be an extra),
--   * a main with extras cannot get a meal_id: its extras would then point at
--     an extra, and the update is refused (on update no action),
--   * the extra shares the main's day and slot (rule 3). Moving a main with
--     extras to another day is refused for the same reason; the app has no
--     such move.
alter table public.plan_entries
  add constraint plan_entries_meal_id_fkey
    foreign key (meal_id, main_is_extra, planned_on, slot)
    references public.plan_entries (id, is_extra, planned_on, slot)
    on delete cascade;

create index plan_entries_meal_id_idx on public.plan_entries (meal_id);

comment on column public.plan_entries.meal_id is
  'Null for a main. For an extra (a side, a dessert), the id of its main. Extras are deleted with their main, share its day and slot, and cannot have extras. Set when the row is created and never changed.';
comment on column public.plan_entries.is_extra is
  'True when meal_id is set. Generated.';
comment on column public.plan_entries.main_is_extra is
  'Generated: false for an extra, null for a main. Lets the foreign key on meal_id require a main.';
comment on table public.plan_entries is
  'The meal plan: one row per planned recipe on a day. A main has a null meal_id. Its extras (sides, a dessert) are rows with meal_id set to the main. Several meals may share a day. Planned is not cooked: cooked meals live in their own log.';

-- meal_id is writable on insert only, so an extra cannot be moved to
-- another meal. The other grants and the policies are unchanged.
grant insert (meal_id) on table public.plan_entries to authenticated;
