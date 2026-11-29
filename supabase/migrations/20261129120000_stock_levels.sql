-- Stock levels, burn down, and a Pantry page (issue #436).
--
-- A stock answer was "Have it" or "Need it" (#376). It is now one of four
-- levels: plenty, some, low ("Running low"), out. The review's simple
-- choice keeps working: "Have it" saves some, "Need it" saves out.
--
-- - pantry_checks gets a level in place of have. Existing rows keep their
--   meaning: have = true becomes some, have = false becomes out. The table
--   stays insert only, one row per answer.
-- - canonical_ingredients.stock_lasts: how fast the household uses an item
--   (fast, normal, slow = 2, 3 or 5 uses per level). It is a property of the
--   item, so it sits on the catalog, which a reset keeps.
-- - household_settings.stock_mode: smart (ask when due and use the
--   estimate), always (ask every review), never (no question, no estimate).
--   stock_check_days stays: it is still the "ask again" interval.
--
-- The estimate is worked out in code (packages/core, stock-check.ts) from
-- the last answer and the cooked log, so the database stores nothing new
-- for it and the cooked log gets no new writes.
--
-- No function is added, so no execute grant is needed. No serial column is
-- added. reset_household_data() already deletes pantry_checks, so it still
-- classifies every table and is not recreated.

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------

create type public.stock_level as enum ('plenty', 'some', 'low', 'out');
create type public.stock_lasts as enum ('fast', 'normal', 'slow');
create type public.stock_mode as enum ('smart', 'always', 'never');

comment on type public.stock_level is
  'How much of an item is left: plenty, some, low (Running low), or out.';
comment on type public.stock_lasts is
  'How fast an item is used: fast (2 uses per level), normal (3), or slow (5).';
comment on type public.stock_mode is
  'How the grocery review treats stock: smart, always ask, or never ask.';

-- ---------------------------------------------------------------------
-- pantry_checks: a level in place of have
-- ---------------------------------------------------------------------

alter table public.pantry_checks add column level public.stock_level;

update public.pantry_checks
set level = case when have then 'some'::public.stock_level else 'out'::public.stock_level end;

alter table public.pantry_checks alter column level set not null;

-- Dropping the column drops its insert grant. The new grant is below.
alter table public.pantry_checks drop column have;

comment on table public.pantry_checks is
  'One row per stock answer: how much of an ingredient is left (level). The newest row for an ingredient is its current answer. Insert only.';
comment on column public.pantry_checks.level is
  'How much was left when the answer was given: plenty, some, low, or out. The review''s "Have it" saves some and "Need it" saves out.';

-- Members still read. An admin or editor inserts the two columns that a
-- person decides; id, checked_at, and checked_by take their defaults.
grant insert (canonical_ingredient_id, level) on table public.pantry_checks to authenticated;

-- ---------------------------------------------------------------------
-- Per-item "lasts" on the catalog
-- ---------------------------------------------------------------------

alter table public.canonical_ingredients
  add column stock_lasts public.stock_lasts not null default 'normal';

comment on column public.canonical_ingredients.stock_lasts is
  'How fast the household uses the item: fast (2 uses per level), normal (3), slow (5). Edited on the Pantry page. Admins and editors update it under the existing catalog policy.';

-- ---------------------------------------------------------------------
-- Household setting: stock mode
-- ---------------------------------------------------------------------

alter table public.household_settings
  add column stock_mode public.stock_mode not null default 'smart';

comment on column public.household_settings.stock_mode is
  'smart (default): ask when due and use the estimate. always: ask in every review. never: no question and no estimate.';

grant update (stock_mode) on table public.household_settings to authenticated;
