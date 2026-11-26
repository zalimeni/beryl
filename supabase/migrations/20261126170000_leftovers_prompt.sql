-- Optional leftovers prompt after Cooked (#372).
--
-- Two columns, no new table, no new function:
--
-- household_settings.ask_leftovers: the household setting "Ask about
-- leftovers after Cooked". Default off. Household size is not new: it is
-- the existing adults and children columns.
--
-- cooked_meals.leftovers_frozen: set when the person answers "Freeze them"
-- to the prompt. It is the only record of that answer, so the Frozen picker
-- can offer the recipe first for a while. It is not a stock list: it is one
-- flag on a cooked row, and undoing the cooked meal deletes it with the row.

-- ---------------------------------------------------------------------
-- household_settings.ask_leftovers
-- ---------------------------------------------------------------------

alter table public.household_settings
  add column ask_leftovers boolean not null default false;

comment on column public.household_settings.ask_leftovers is
  'When true, marking a weeknight meal cooked can ask "Leftovers?". Default false.';

-- Same shape as the other settings columns: the one row exists, nobody
-- inserts or deletes it, and admins and editors update it (the existing
-- policy). service_role holds no table right.
grant update (ask_leftovers) on table public.household_settings to authenticated;

-- ---------------------------------------------------------------------
-- cooked_meals.leftovers_frozen
-- ---------------------------------------------------------------------

alter table public.cooked_meals
  add column leftovers_frozen boolean not null default false;

comment on column public.cooked_meals.leftovers_frozen is
  'True when the leftovers of this cooked meal were frozen (the answer "Freeze them"). The Frozen picker offers the recipe first for 3 months. Not a stock list.';

-- The log had no update before: a wrong entry is deleted and logged again.
-- Only this one column is writable, so the day, recipe, and plan link stay
-- fixed. The policy matches the insert and delete policies.
grant update (leftovers_frozen) on table public.cooked_meals to authenticated;

create policy cooked_meals_update_admin_editor on public.cooked_meals
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
