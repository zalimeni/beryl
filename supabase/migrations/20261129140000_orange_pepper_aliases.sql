-- Orange peppers resolve to the bell pepper (issue #439).
--
-- "2 orange peppers" had no catalog match, while red, green, and yellow
-- peppers already point at their bell pepper. Orange has no ingredient of
-- its own, so these names attach to the plain bell pepper. The parser
-- reads a counted "peppers" as a bell pepper (PARSER_VERSION 9), and a
-- coloured pepper reaches the catalog by its colour.
--
-- Safe on a database that already has rows:
-- - An alias that exists is skipped (on conflict (alias)).
-- - An alias that equals an ingredient name is skipped, so a name is never
--   also an alias.
-- - An alias attaches to the ingredient named "bell pepper", if it exists.
--
-- No grants, policies, or functions change. Applying it twice is a no-op.

insert into public.ingredient_aliases (canonical_ingredient_id, alias)
select ci.id, v.alias
from (
  values
    ('bell pepper', 'orange pepper'),
    ('bell pepper', 'orange bell pepper'),
    ('bell pepper', 'orange capsicum'),
    ('bell pepper', 'orange sweet pepper')
) as v (canonical, alias)
join public.canonical_ingredients as ci on ci.name = v.canonical
where not exists (
  select 1 from public.canonical_ingredients as taken where taken.name = v.alias
)
on conflict (alias) do nothing;
