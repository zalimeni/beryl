-- Buy-as kind on catalog ingredients (#293).
--
-- How a household buys an ingredient: `pantry` (on the shelf, unticked in
-- the grocery review step), `whole` (one line, no amount), or `measured`
-- (a line with the amount the recipes need). Null means "not sure".
--
-- No grant, policy, or function changes. The table grant to `authenticated`
-- (select, insert, update, delete) is a table-level grant, so it covers this
-- column, and the admin and editor policies on canonical_ingredients already
-- decide who may read and update the row. `anon` and `service_role` hold no
-- privilege on the table, so they have none on the column.
--
-- Rollback:
--   alter table public.canonical_ingredients drop column buy_as;
--   drop type public.grocery_buy_as;

create type public.grocery_buy_as as enum ('pantry', 'whole', 'measured');

comment on type public.grocery_buy_as is
  'How a household buys an ingredient: pantry (on the shelf), whole (one item, no amount), or measured (by the amount a recipe needs).';

alter table public.canonical_ingredients
  add column buy_as public.grocery_buy_as;

comment on column public.canonical_ingredients.buy_as is
  'How the household buys this ingredient. Null means not decided: the grocery review step shows it under "Not sure".';
