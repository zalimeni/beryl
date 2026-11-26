-- Plan a day off or a free-text meal, and a fourth kind: frozen (issue #351).
--
-- 1. A plan entry holds either a recipe or a short note, never both and
--    never neither. A note is the household's own text, such as "Order in
--    pizza" or "Day off". It is a main only: sides and desserts (extras)
--    belong to recipe mains.
-- 2. The plan_slot enum gets a fourth value, `frozen`: something prepped or
--    bought outside the planning cycle.
--
-- `alter type ... add value` runs inside the migration transaction here,
-- which Postgres 12 and later allow. The new value cannot be used until the
-- transaction commits, so nothing in this file uses `frozen`: no check, no
-- index, no row. Every other function, view, and check on plan_entries was
-- read first; none lists the slots (production, 25 Nov: no function or view
-- mentions plan_slot or plan_entries).
--
-- No new function, so no new execute grant. Row-level security and the
-- policies are unchanged. Only the grants on the new column are added.

alter type public.plan_slot add value if not exists 'frozen';

alter table public.plan_entries
  alter column recipe_id drop not null,
  add column note text,
  -- True for a note entry. Stored, so a foreign key can use it.
  add column is_note boolean
    generated always as (note is not null) stored,
  -- What an extra requires of its main: that the main is not a note. It is
  -- false for an extra and null for a main, so a main has no foreign key to
  -- check. It exists only so the foreign key below can name a constant.
  add column main_is_note boolean
    generated always as (case when meal_id is not null then false end) stored;

-- Exactly one of recipe or note. A note is 1 to 120 characters and not
-- blank. The app trims it first; the database only refuses the empty case.
alter table public.plan_entries
  add constraint plan_entries_recipe_xor_note
    check ((recipe_id is null) <> (note is null)),
  add constraint plan_entries_note_length
    check (note is null or (char_length(note) between 1 and 120 and btrim(note) <> '')),
  -- Extras are recipes. (The foreign key below also keeps an extra off a
  -- note main.)
  add constraint plan_entries_extra_has_recipe
    check (meal_id is null or recipe_id is not null);

-- The recipe key leaves notes alone: a null recipe_id never clashes. Give
-- notes a key of their own, so the same note cannot be on a day and kind
-- twice, the same as a recipe.
create unique index plan_entries_day_slot_note_key
  on public.plan_entries (planned_on, slot, note)
  where note is not null;

-- The extras foreign key now also names is_note, so an extra can only hang
-- from a main that is a recipe. Replace it and its target key together.
alter table public.plan_entries
  drop constraint plan_entries_meal_id_fkey;
alter table public.plan_entries
  drop constraint plan_entries_meal_target_key;
alter table public.plan_entries
  add constraint plan_entries_meal_target_key
    unique (id, is_extra, is_note, planned_on, slot);
alter table public.plan_entries
  add constraint plan_entries_meal_id_fkey
    foreign key (meal_id, main_is_extra, main_is_note, planned_on, slot)
    references public.plan_entries (id, is_extra, is_note, planned_on, slot)
    on delete cascade;

comment on column public.plan_entries.recipe_id is
  'The planned recipe, or null for a note entry (then note is set). Deleting the recipe removes it from the plan.';
comment on column public.plan_entries.note is
  'Free text for a meal with no recipe, such as "Day off" or "Order in pizza", 1 to 120 characters. Exactly one of recipe_id and note is set. Household text: show it as text only. A note is a main, never an extra.';
comment on column public.plan_entries.is_note is
  'True when note is set. Generated.';
comment on column public.plan_entries.main_is_note is
  'Generated: false for an extra, null for a main. Lets the foreign key on meal_id require a recipe main.';
comment on type public.plan_slot is
  'What kind of meal a plan entry is: a prep session (cook ahead), a weeknight meal, leftovers, or frozen (prepped or bought outside the planning cycle).';

-- note is writable on insert and update, as recipe_id is.
grant insert (note) on table public.plan_entries to authenticated;
grant update (note) on table public.plan_entries to authenticated;
