-- Import log with undo (issue #378, part 1).
--
-- Every import run (a link, a Paprika file, an Instagram collection, a
-- share from Add recipes or Send to Beryl) is logged: when, who, the source,
-- the recipes it created or replaced, and the catalog ingredients that
-- appeared while it created them.
--
-- Owner decisions (25 Nov):
--
-- - No snapshots. Undo never restores a replaced recipe.
-- - Undo works for any run in any order. It deletes only recipes that the
--   run created and that nobody changed since. "Changed since" means edited
--   (the rule of #334: a later editor save, a correction, a fixed line) or
--   replaced by a later run (import_run_recipes.last_run_id).
-- - Catalog ingredients that the run created and that nothing else uses
--   are deleted with it.
--
-- No API role writes the log tables. The web app logs through
-- record_import_batch() and the Add recipes Edge Function through
-- recipes_record_import(), both security definer, and undo is
-- undo_import_run(), also security definer. Each checks its caller and
-- what it is asked to log.

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table public.import_runs (
  id uuid not null default gen_random_uuid(),
  source text not null,
  label text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid,
  removed_count integer,
  kept_count integer,
  removed_ingredients integer,
  constraint import_runs_pkey primary key (id),
  constraint import_runs_source_check
    check (source in ('link', 'paprika', 'instagram', 'shared')),
  constraint import_runs_label_check
    check (label is null or char_length(label) between 1 and 100),
  constraint import_runs_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint import_runs_undone_by_fkey
    foreign key (undone_by) references auth.users (id) on delete set null
);
comment on table public.import_runs is
  'One row per import run. Written by record_import_batch() and recipes_record_import(); the undo fields only by undo_import_run().';
comment on column public.import_runs.source is
  'link, paprika, instagram, or shared (Add recipes and Send to Beryl).';
comment on column public.import_runs.label is
  'A short public label, such as the site host of a link. Never a file name or a person.';
comment on column public.import_runs.created_by is
  'The member who ran it, or the member who issued the device for a share. Null when that member is gone.';
comment on column public.import_runs.undone_at is
  'When undo last ran for this run. Null if it never did.';

create table public.import_run_recipes (
  id uuid not null default gen_random_uuid(),
  run_id uuid not null,
  recipe_id uuid,
  kind text not null,
  last_run_id uuid not null,
  created_at timestamptz not null default now(),
  constraint import_run_recipes_pkey primary key (id),
  constraint import_run_recipes_kind_check check (kind in ('created', 'replaced')),
  constraint import_run_recipes_run_id_fkey
    foreign key (run_id) references public.import_runs (id) on delete cascade,
  constraint import_run_recipes_last_run_id_fkey
    foreign key (last_run_id) references public.import_runs (id) on delete cascade,
  -- A deleted recipe keeps its log row, so the counts of a run stay true.
  constraint import_run_recipes_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete set null,
  constraint import_run_recipes_run_recipe_key unique (run_id, recipe_id)
);
comment on table public.import_run_recipes is
  'The recipes a run created or replaced. recipe_id is null once the recipe is deleted.';
comment on column public.import_run_recipes.last_run_id is
  'The run that last wrote the recipe. On a created row, a later run that replaces the recipe moves it, which is how undo sees "replaced since".';

-- A recipe has one creating run.
create unique index import_run_recipes_one_creator_idx
  on public.import_run_recipes (recipe_id) where kind = 'created';
create index import_run_recipes_run_id_idx on public.import_run_recipes (run_id);
create index import_run_recipes_last_run_id_idx on public.import_run_recipes (last_run_id);

create table public.import_run_ingredients (
  run_id uuid not null,
  ingredient_id uuid not null,
  constraint import_run_ingredients_pkey primary key (run_id, ingredient_id),
  constraint import_run_ingredients_run_id_fkey
    foreign key (run_id) references public.import_runs (id) on delete cascade,
  constraint import_run_ingredients_ingredient_id_fkey
    foreign key (ingredient_id) references public.canonical_ingredients (id) on delete cascade
);
comment on table public.import_run_ingredients is
  'Catalog ingredients that came into being while a run created its recipes, and that those recipes use. Undo removes the ones nothing else uses.';
create index import_run_ingredients_ingredient_id_idx
  on public.import_run_ingredients (ingredient_id);

-- ---------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------

alter table public.import_runs enable row level security;
alter table public.import_run_recipes enable row level security;
alter table public.import_run_ingredients enable row level security;

revoke all on table public.import_runs, public.import_run_recipes, public.import_run_ingredients
  from anon, authenticated, service_role;
grant select on table public.import_runs, public.import_run_recipes,
  public.import_run_ingredients to authenticated;
-- Select only. Every write goes through the security definer functions
-- below, which check the caller, the run, and the recipes. A direct insert
-- could forge a log row for a recipe the run never made, and undo would then
-- delete it.

create policy import_runs_select_admin_editor on public.import_runs
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy import_run_recipes_select_admin_editor on public.import_run_recipes
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy import_run_ingredients_select_admin_editor on public.import_run_ingredients
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- ---------------------------------------------------------------------
-- record_import_batch (web app)
-- ---------------------------------------------------------------------

-- Security definer, because no API role may write the log tables. It checks
-- the caller itself, first: admin or editor only. The run must be the
-- caller's own, of this source, and not undone. A created recipe must have
-- been made in the last ten minutes and have no creating row yet (as in
-- recipes_record_import), so a recipe that was already there cannot be put
-- into a run and then undone. A replaced recipe must already have a creating
-- row and have been written in the last ten minutes. last_run_id is set
-- only here. A run id comes from the caller, so a run can take many
-- batches. A repeated batch changes nothing.
create function public.record_import_batch(
  p_run_id uuid,
  p_source text,
  p_label text,
  p_created uuid[],
  p_replaced uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_run_id is null then
    raise exception 'run id is required' using errcode = '22023';
  end if;
  if pg_catalog.cardinality(coalesce(p_created, '{}')) > 1000
     or pg_catalog.cardinality(coalesce(p_replaced, '{}')) > 1000 then
    raise exception 'too many recipes in one batch' using errcode = '22023';
  end if;

  insert into public.import_runs (id, source, label, created_by)
  values (p_run_id, p_source, nullif(p_label, ''), (select auth.uid()))
  on conflict (id) do nothing;

  -- The run must be the caller's own, of this source, and not undone.
  perform 1
  from public.import_runs as r
  where r.id = p_run_id
    and r.created_by = (select auth.uid())
    and r.source = p_source
    and r.undone_at is null;
  if not found then
    raise exception 'import run not found' using errcode = 'P0002';
  end if;

  insert into public.import_run_recipes (run_id, recipe_id, kind, last_run_id)
  select p_run_id, rec.id, 'created', p_run_id
  from public.recipes as rec
  where rec.id = any (coalesce(p_created, '{}'))
    and rec.created_at > pg_catalog.now() - interval '10 minutes'
    and not exists (
      select 1 from public.import_run_recipes as c
      where c.recipe_id = rec.id and c.kind = 'created'
    )
  on conflict do nothing;

  -- Only a recipe that has a creating row can be replaced into the log, and
  -- only one written just now.
  insert into public.import_run_recipes (run_id, recipe_id, kind, last_run_id)
  select p_run_id, rec.id, 'replaced', p_run_id
  from public.recipes as rec
  where rec.id = any (coalesce(p_replaced, '{}'))
    and rec.updated_at > pg_catalog.now() - interval '10 minutes'
    and exists (
      select 1 from public.import_run_recipes as c
      where c.recipe_id = rec.id and c.kind = 'created'
    )
  on conflict do nothing;

  -- A later run wrote these recipes: their creating run no longer owns them.
  update public.import_run_recipes as l
  set last_run_id = p_run_id
  where l.kind = 'created'
    and l.run_id <> p_run_id
    and l.recipe_id in (
      select r.recipe_id from public.import_run_recipes as r
      where r.run_id = p_run_id and r.kind = 'replaced'
    );

  -- Ingredients that came into being with the recipe that uses them: the
  -- entry is no older than that recipe.
  insert into public.import_run_ingredients (run_id, ingredient_id)
  select distinct p_run_id, ci.id
  from public.import_run_recipes as l
  join public.recipes as rec on rec.id = l.recipe_id
  join public.recipe_ingredients as ri on ri.recipe_id = rec.id
  join public.canonical_ingredients as ci on ci.id = ri.canonical_ingredient_id
  where l.run_id = p_run_id
    and l.kind = 'created'
    and ci.created_at >= rec.created_at
  on conflict do nothing;
end;
$$;
comment on function public.record_import_batch(uuid, text, text, uuid[], uuid[]) is
  'Logs one batch of an import run (a blank label is stored as null). Admin or editor only (42501). Starts the run if it is new; P0002 when the run is not the caller''s, of another source, or undone. Records created recipes (at most 1000) only when made in the last ten minutes with no creating row; records replaced recipes only when they have a creating row and were written in the last ten minutes, and moves last_run_id on that creating row. Records the catalog ingredients each created recipe uses that are no older than that recipe.';

revoke execute on function public.record_import_batch(uuid, text, text, uuid[], uuid[])
  from public, anon, service_role;
grant execute on function public.record_import_batch(uuid, text, text, uuid[], uuid[])
  to authenticated;

-- ---------------------------------------------------------------------
-- Internal helpers (owner only)
-- ---------------------------------------------------------------------

-- The one definition of "changed since". It matches isEdited() in
-- apps/web/lib/recipes/import/replace.ts (#334): a correction, a fixed
-- line, or a later editor save, plus the rule of this issue: replaced by a
-- later run. Only recipes that the run created and that still exist.
create function public.import_run_state(p_run_id uuid)
returns table (recipe_id uuid, title text, state text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    rec.id,
    rec.title,
    case
      when l.last_run_id <> l.run_id then 'replaced_later'
      when rec.reviewed_at > rec.created_at
        or exists (select 1 from public.parse_corrections as pc where pc.recipe_id = rec.id)
        or exists (
          select 1 from public.recipe_ingredients as ri
          where ri.recipe_id = rec.id and ri.fixed_at is not null
        ) then 'edited'
      else 'untouched'
    end
  from public.import_run_recipes as l
  join public.recipes as rec on rec.id = l.recipe_id
  where l.run_id = p_run_id and l.kind = 'created';
$$;
comment on function public.import_run_state(uuid) is
  'Internal. For each recipe a run created and that still exists: untouched, edited (the #334 rule), or replaced_later.';
revoke execute on function public.import_run_state(uuid)
  from public, anon, authenticated, service_role;

-- Ingredients the run recorded that nothing else needs once p_delete is gone.
create function public.import_run_removable_ingredients(p_run_id uuid, p_delete uuid[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ri.ingredient_id
  from public.import_run_ingredients as ri
  where ri.run_id = p_run_id
    and not exists (
      select 1 from public.recipe_ingredients as line
      where line.canonical_ingredient_id = ri.ingredient_id
        and not (line.recipe_id = any (coalesce(p_delete, '{}')))
    )
    and not exists (
      select 1 from public.ingredient_aliases as a
      where a.canonical_ingredient_id = ri.ingredient_id
    )
    and not exists (
      select 1 from public.preferences as p
      where p.canonical_ingredient_id = ri.ingredient_id
    )
    and not exists (
      select 1 from public.grocery_queue as q
      where q.canonical_ingredient_id = ri.ingredient_id
    )
    and not exists (
      select 1 from public.grocery_purchases as gp
      where gp.canonical_ingredient_id = ri.ingredient_id
    );
$$;
comment on function public.import_run_removable_ingredients(uuid, uuid[]) is
  'Internal. The catalog ingredients a run recorded that no recipe line outside p_delete uses, and that have no alias, preference, or grocery row.';
revoke execute on function public.import_run_removable_ingredients(uuid, uuid[])
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- import_run_preview and undo_import_run
-- ---------------------------------------------------------------------

-- Both are security definer. Undo writes the undone fields of import_runs,
-- which no API role may write, and deletes across recipes and the catalog in
-- one transaction. Security invoker would need update rights on the undo
-- fields, and a client could then mark a run undone without undoing it. So
-- each function checks the caller itself: a signed-in admin or editor only.
-- Everything is schema-qualified and search_path is empty.
create function public.import_run_preview(p_run_id uuid, p_include uuid[] default '{}')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  delete_ids uuid[];
  result jsonb;
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.import_runs as r where r.id = p_run_id) then
    raise exception 'import run not found' using errcode = 'P0002';
  end if;

  select coalesce(pg_catalog.array_agg(s.recipe_id), '{}') into delete_ids
  from public.import_run_state(p_run_id) as s
  where s.state = 'untouched' or s.recipe_id = any (coalesce(p_include, '{}'));

  select pg_catalog.jsonb_build_object(
    'source', r.source,
    'undone_at', r.undone_at,
    'delete', pg_catalog.cardinality(delete_ids),
    'changed', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('id', s.recipe_id, 'title', s.title, 'reason', s.state)
        order by s.title, s.recipe_id)
      from public.import_run_state(p_run_id) as s
      where s.state <> 'untouched'
    ), '[]'::jsonb),
    'replaced', (
      select pg_catalog.count(*) from public.import_run_recipes as l
      where l.run_id = p_run_id and l.kind = 'replaced'
    ),
    'plan_entries', (
      select pg_catalog.count(*) from public.plan_entries as pe
      where pe.recipe_id = any (delete_ids)
    ),
    'cooked_meals', (
      select pg_catalog.count(*) from public.cooked_meals as cm
      where cm.recipe_id = any (delete_ids)
    ),
    'ingredients', (
      select pg_catalog.count(*)
      from public.import_run_removable_ingredients(p_run_id, delete_ids)
    )
  ) into result
  from public.import_runs as r
  where r.id = p_run_id;
  return result;
end;
$$;
comment on function public.import_run_preview(uuid, uuid[]) is
  'What undo of a run would do, for the confirm step: {source, undone_at, delete, changed: [{id, title, reason}], replaced, plan_entries, cooked_meals, ingredients}. p_include lists changed recipes the person ticked. Admin or editor only (42501).';
revoke execute on function public.import_run_preview(uuid, uuid[]) from public, anon, service_role;
grant execute on function public.import_run_preview(uuid, uuid[]) to authenticated;

create function public.undo_import_run(p_run_id uuid, p_include uuid[] default '{}')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  delete_ids uuid[];
  gone_ids uuid[];
  kept integer;
  ingredient_ids uuid[];
  ingredients_removed integer := 0;
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- Lock the run: two undos of one run take turns.
  perform 1 from public.import_runs as r where r.id = p_run_id for update;
  if not found then
    raise exception 'import run not found' using errcode = 'P0002';
  end if;

  -- Untouched recipes, plus changed ones the person ticked. A ticked id that
  -- this run did not create is ignored.
  select coalesce(pg_catalog.array_agg(s.recipe_id), '{}') into delete_ids
  from public.import_run_state(p_run_id) as s
  where s.state = 'untouched' or s.recipe_id = any (coalesce(p_include, '{}'));

  select coalesce(pg_catalog.array_agg(i), '{}') into ingredient_ids
  from public.import_run_removable_ingredients(p_run_id, delete_ids) as i;

  -- Lines, plan entries, cooked meals, grocery links, and To fix items go
  -- with a recipe (cascade). The log rows stay, with recipe_id null.
  with gone as (
    delete from public.recipes as rec
    where rec.id = any (delete_ids)
    returning rec.id
  )
  select coalesce(pg_catalog.array_agg(gone.id), '{}') into gone_ids from gone;

  -- The ingredients are checked again, now that the lines are gone.
  with removed as (
    delete from public.canonical_ingredients as ci
    where ci.id = any (ingredient_ids)
      and not exists (
        select 1 from public.recipe_ingredients as line
        where line.canonical_ingredient_id = ci.id
      )
    returning ci.id
  )
  select pg_catalog.count(*) into ingredients_removed from removed;

  select pg_catalog.count(*) into kept
  from public.import_run_state(p_run_id);

  update public.import_runs as r
  set undone_at = pg_catalog.now(),
      undone_by = (select auth.uid()),
      removed_count = coalesce(r.removed_count, 0) + pg_catalog.cardinality(gone_ids),
      kept_count = kept,
      removed_ingredients = coalesce(r.removed_ingredients, 0) + ingredients_removed
  where r.id = p_run_id;

  return pg_catalog.jsonb_build_object(
    'removed', pg_catalog.to_jsonb(gone_ids),
    'kept', kept,
    'ingredients_removed', ingredients_removed
  );
end;
$$;
comment on function public.undo_import_run(uuid, uuid[]) is
  'Undoes one run in one transaction. Deletes the recipes the run created that are untouched (see import_run_state), plus the changed ones listed in p_include; deletes the catalog ingredients the run recorded that nothing else uses; stamps the run. Never restores a replaced recipe. Returns {removed: [recipe ids], kept, ingredients_removed}. The caller deletes the picture files of the removed ids. Admin or editor only (42501); P0002 when the run does not exist.';
revoke execute on function public.undo_import_run(uuid, uuid[]) from public, anon, service_role;
grant execute on function public.undo_import_run(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- recipes_record_import (Add recipes Edge Function)
-- ---------------------------------------------------------------------

-- The share saved one recipe. This logs it as a run of its own. The device
-- check is the same as every recipes function. The recipe must be new (made
-- in the last ten minutes) and not already logged, so a device cannot put
-- an old recipe into a log it could then undo.
create function public.recipes_record_import(device_token_hash text, recipe_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  issuer uuid;
  found_recipe public.recipes;
  new_run uuid;
begin
  select d.created_by into issuer from public.grocery_devices as d where d.id = device;

  select rec.* into found_recipe
  from public.recipes as rec
  where rec.id = recipe_id
    and rec.created_at > pg_catalog.now() - interval '10 minutes'
    and not exists (
      select 1 from public.import_run_recipes as l
      where l.recipe_id = rec.id and l.kind = 'created'
    );
  if not found then
    return;
  end if;

  insert into public.import_runs (source, label, created_by)
  values (
    'shared',
    pg_catalog.left((pg_catalog.regexp_match(found_recipe.source_url, '^https?://([^/?#]+)'))[1], 100),
    issuer
  )
  returning id into new_run;

  insert into public.import_run_recipes (run_id, recipe_id, kind, last_run_id)
  values (new_run, found_recipe.id, 'created', new_run);

  insert into public.import_run_ingredients (run_id, ingredient_id)
  select distinct new_run, ci.id
  from public.recipe_ingredients as ri
  join public.canonical_ingredients as ci on ci.id = ri.canonical_ingredient_id
  where ri.recipe_id = found_recipe.id
    and ci.created_at >= found_recipe.created_at
  on conflict do nothing;
end;
$$;
comment on function public.recipes_record_import(text, uuid) is
  'For the recipes Edge Function, after it saved a recipe. Checks the device (see recipes_device) and logs the recipe as a shared import run, only when the recipe was made in the last ten minutes and is not logged yet. Otherwise does nothing. Raises SQLSTATE 28000 or BR403.';
revoke execute on function public.recipes_record_import(text, uuid)
  from public, anon, authenticated;
grant execute on function public.recipes_record_import(text, uuid) to service_role;

-- ---------------------------------------------------------------------
-- reset_household_data: also delete the import log
-- ---------------------------------------------------------------------

-- The definition of 20261126060000_reset_household_data.sql, unchanged
-- except for three deletes (children first) and one more key in the result,
-- "import_runs". The log describes recipes that a reset deletes, so it goes
-- too. Signature, security definer, search_path, the admin check first, the
-- two advisory locks, and the grants are as in that migration.
create or replace function public.reset_household_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_recipes integer;
  v_lines integer;
  v_plan integer;
  v_cooked integer;
  v_queue integer;
  v_purchases integer;
  v_mirror integer;
  v_attention integer;
  v_failed integer;
  v_corrections integer;
  v_pictures integer;
  v_runs integer;
begin
  -- Admin check first. A null role (no member row) is not 'admin'.
  if public.current_member_role() is distinct from 'admin'::public.member_role then
    raise exception 'only an admin can reset household data'
      using errcode = '42501';
  end if;

  -- The same locks, in the same order, as grocery_sync_push_v2() and
  -- grocery_queue_send(), so a push or a send in flight finishes first and
  -- none sees half a reset. A recipe saved at the same moment takes no
  -- lock and may survive.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_sync_push_v2', 0));
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_queue_send', 0));

  select pg_catalog.count(*) into v_pictures
  from public.recipes as r
  where r.image_path is not null;

  select pg_catalog.count(*) into v_failed
  from public.attention_items as a
  where a.kind = 'import_failed';

  delete from public.parse_corrections where true;
  get diagnostics v_corrections = row_count;

  delete from public.grocery_purchases where true;
  get diagnostics v_purchases = row_count;

  delete from public.grocery_queue_recipes where true;

  delete from public.grocery_queue where true;
  get diagnostics v_queue = row_count;

  delete from public.grocery_list_items where true;
  get diagnostics v_mirror = row_count;

  delete from public.cooked_meals where true;
  get diagnostics v_cooked = row_count;

  -- Extras point at their main with on delete cascade; one statement
  -- removes every row, so the order inside the table does not matter.
  delete from public.plan_entries where true;
  get diagnostics v_plan = row_count;

  delete from public.attention_items where true;
  get diagnostics v_attention = row_count;

  -- The import log, children first.
  delete from public.import_run_ingredients where true;
  delete from public.import_run_recipes where true;
  delete from public.import_runs where true;
  get diagnostics v_runs = row_count;

  delete from public.recipe_ingredients where true;
  get diagnostics v_lines = row_count;

  delete from public.recipes where true;
  get diagnostics v_recipes = row_count;

  return pg_catalog.jsonb_build_object(
    'recipes', v_recipes,
    'recipe_lines', v_lines,
    'plan_entries', v_plan,
    'cooked_meals', v_cooked,
    'grocery_lines', v_queue,
    'grocery_purchases', v_purchases,
    'grocery_mirror_items', v_mirror,
    'to_fix_items', v_attention,
    'failed_imports', v_failed,
    'corrections', v_corrections,
    'pictures', v_pictures,
    'import_runs', v_runs
  );
end;
$$;

comment on function public.reset_household_data() is
  'Deletes the household''s recipes, ingredient lines, plan, cooked log, grocery lines and purchases, To fix items, corrections, and the import log, in one transaction (#377, #378). Admins only. Keeps members, devices, settings, preferences, and the ingredient catalog. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data() from public, anon, service_role;
grant execute on function public.reset_household_data() to authenticated;
