-- Catalog cleanup (#378, part 2): what uses each catalog entry, and a delete
-- that refuses a used entry.
--
-- An entry is "unused" by the same rule as import_run_removable_ingredients
-- (20261126070000): no recipe line, no alias the entry owns, no preference,
-- no grocery queue row, and no grocery purchase points at it. Deleting an
-- entry that has a recipe line would not fail, because the foreign keys are
-- "on delete set null": the line would lose its ingredient and the recipe
-- would quietly change. So the delete is a function that checks and deletes
-- under a row lock, not a bare delete from the client.
--
-- Access:
-- - catalog_usage: a security invoker view. It reads each table with the
--   caller's rights, so row-level security applies. Admin and editor read
--   every table it uses.
-- - delete_unused_catalog_entry: security definer, admin or editor checked
--   inside. 42501 for anyone else, P0002 when the entry is gone, 55006 when
--   it is in use.
-- - anon and service_role get nothing.

-- ---------------------------------------------------------------------
-- View: catalog_usage
-- ---------------------------------------------------------------------

create view public.catalog_usage
with (security_invoker = true) as
  select
    c.id as ingredient_id,
    coalesce(rl.n, 0)::integer as recipe_lines,
    coalesce(rl.recipes, 0)::integer as recipes,
    coalesce(al.n, 0)::integer as aliases,
    coalesce(pf.n, 0)::integer as preferences,
    coalesce(gq.n, 0)::integer as queue_rows,
    coalesce(gp.n, 0)::integer as purchases,
    (
      coalesce(rl.n, 0) = 0
      and coalesce(al.n, 0) = 0
      and coalesce(pf.n, 0) = 0
      and coalesce(gq.n, 0) = 0
      and coalesce(gp.n, 0) = 0
    ) as unused
  from public.canonical_ingredients as c
  left join (
    select canonical_ingredient_id as id, count(*) as n, count(distinct recipe_id) as recipes
    from public.recipe_ingredients
    where canonical_ingredient_id is not null
    group by canonical_ingredient_id
  ) as rl on rl.id = c.id
  left join (
    select canonical_ingredient_id as id, count(*) as n
    from public.ingredient_aliases
    group by canonical_ingredient_id
  ) as al on al.id = c.id
  left join (
    select canonical_ingredient_id as id, count(*) as n
    from public.preferences
    where canonical_ingredient_id is not null
    group by canonical_ingredient_id
  ) as pf on pf.id = c.id
  left join (
    select canonical_ingredient_id as id, count(*) as n
    from public.grocery_queue
    where canonical_ingredient_id is not null
    group by canonical_ingredient_id
  ) as gq on gq.id = c.id
  left join (
    select canonical_ingredient_id as id, count(*) as n
    from public.grocery_purchases
    where canonical_ingredient_id is not null
    group by canonical_ingredient_id
  ) as gp on gp.id = c.id;

comment on view public.catalog_usage is
  'One row per catalog ingredient: how many recipe lines (and recipes), owned aliases, preferences, grocery queue rows and purchases use it. unused is true when all are zero, the same rule as import_run_removable_ingredients. Subject to the caller''s row-level security.';
comment on column public.catalog_usage.unused is
  'True when nothing uses the ingredient, so it may be deleted.';

revoke all on table public.catalog_usage from anon, authenticated, service_role;
grant select on table public.catalog_usage to authenticated;

-- ---------------------------------------------------------------------
-- delete_unused_catalog_entry
-- ---------------------------------------------------------------------

-- The row is locked first (for update). A concurrent save of a recipe line,
-- an alias, or a grocery row that points at the entry takes a key-share lock
-- on it through its foreign key, so it either finishes before the check and
-- is seen, or waits until this delete is done and then fails its foreign key.
create function public.delete_unused_catalog_entry(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  locked uuid;
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select c.id into locked
  from public.canonical_ingredients as c
  where c.id = p_id
  for update;
  if locked is null then
    raise exception 'catalog entry not found' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.recipe_ingredients as l where l.canonical_ingredient_id = p_id)
     or exists (select 1 from public.ingredient_aliases as a where a.canonical_ingredient_id = p_id)
     or exists (select 1 from public.preferences as p where p.canonical_ingredient_id = p_id)
     or exists (select 1 from public.grocery_queue as q where q.canonical_ingredient_id = p_id)
     or exists (select 1 from public.grocery_purchases as gp where gp.canonical_ingredient_id = p_id)
  then
    raise exception 'catalog entry is in use' using errcode = '55006';
  end if;

  delete from public.canonical_ingredients as c where c.id = p_id;
end;
$$;
comment on function public.delete_unused_catalog_entry(uuid) is
  'Deletes one catalog ingredient only when nothing uses it (no recipe line, owned alias, preference, grocery queue row or purchase). Admin or editor only (42501). P0002 when not found, 55006 when in use.';
revoke execute on function public.delete_unused_catalog_entry(uuid) from public, anon, service_role;
grant execute on function public.delete_unused_catalog_entry(uuid) to authenticated;
