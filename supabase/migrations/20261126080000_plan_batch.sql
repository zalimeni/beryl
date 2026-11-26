-- A batch size on a planned meal (issue #381, part 2).
--
-- A batch multiplies the ingredient amounts of a recipe: half, one, two,
-- three, or four times. It is stored on each plan entry, so "Add the week to
-- groceries" sends the amounts for the batch that was planned. The recipe
-- page's batch chips are not stored; they only set the batch for one send.
--
-- 1. `batch` is a number, default 1, one of 0.5, 1, 2, 3, 4. Every existing
--    entry is a batch of 1.
-- 2. Only a meal that is cooked from a recipe can have a batch. A Leftovers
--    entry, a Frozen entry, and a note stay at 1: nothing is cooked for them,
--    so there is nothing to multiply.
--
-- Only reset_household_data touches plan_entries, and it only deletes rows,
-- so it does not need the new column. No function reads or writes batch (the
-- grocery send function takes amounts that the app has already scaled), so
-- no function changes and there is no new execute grant. Row-level security
-- and the policies are unchanged. Only the column grants for `batch` are
-- added, the same as for `note` and `meal_id`: authenticated members may set
-- it on insert and update, and service_role already has every column.

alter table public.plan_entries
  add column batch numeric not null default 1,
  add constraint plan_entries_batch_allowed
    check (batch in (0.5, 1, 2, 3, 4)),
  add constraint plan_entries_batch_only_cooked
    check (batch = 1 or (slot in ('prep_session', 'weeknight_meal') and recipe_id is not null));

comment on column public.plan_entries.batch is
  'How many times the recipe is made: 0.5, 1, 2, 3, or 4. Multiplies the ingredient amounts that go to groceries. Always 1 for a note, Leftovers, and Frozen. Default 1.';

grant insert (batch) on table public.plan_entries to authenticated;
grant update (batch) on table public.plan_entries to authenticated;
