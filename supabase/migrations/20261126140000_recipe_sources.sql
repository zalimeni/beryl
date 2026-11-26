-- Keep the source data of imported recipes (issue #326).
--
-- One row per recipe holds what the recipe was imported from, so a person
-- can read it when debugging or fixing the recipe: the reader-view Markdown
-- of a page, the readable fields of a Paprika recipe, an Instagram caption,
-- or the text a share carried. The content is untrusted data. The app shows
-- it as text and never as markup, and the connector does not return it.
--
-- Access follows recipes: admins and editors read. No API role writes the
-- table. The web app writes through save_recipe_source() and the recipes
-- Edge Function through recipes_save_source(), both security definer, so a
-- row can only be made for a recipe that exists, within the limits.
--
-- Undo of an import run deletes recipes, and the foreign key cascade takes
-- their source rows with them, so undo_import_run() needs no change.
-- reset_household_data() is replaced below to delete the rows by name.

-- ---------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------

create table public.recipe_sources (
  recipe_id uuid not null,
  source_kind text not null,
  source_url text,
  content text not null,
  captured_at timestamptz not null default now(),
  constraint recipe_sources_pkey primary key (recipe_id),
  constraint recipe_sources_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete cascade,
  constraint recipe_sources_kind_check
    check (source_kind in ('link', 'paprika', 'instagram', 'shared')),
  constraint recipe_sources_url_check
    check (source_url is null
      or (char_length(source_url) <= 2000 and source_url ~* '^https?://')),
  constraint recipe_sources_content_check
    check (char_length(content) between 1 and 100000)
);
comment on table public.recipe_sources is
  'What an imported recipe was imported from, one row per recipe, as text or minimal Markdown. Untrusted data: never render it as markup. Written only by save_recipe_source() and recipes_save_source().';
comment on column public.recipe_sources.source_kind is
  'link, paprika, instagram, or shared (Add recipes and Send to Beryl).';
comment on column public.recipe_sources.content is
  'Plain text or minimal Markdown, at most 100000 characters. A cut is marked in the text.';
comment on column public.recipe_sources.captured_at is
  'When the source was last stored. A replace from the same source updates it.';

-- ---------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------

alter table public.recipe_sources enable row level security;

revoke all on table public.recipe_sources from anon, authenticated, service_role;
grant select on table public.recipe_sources to authenticated;
-- Select only. Every write goes through the functions below.

create policy recipe_sources_select_admin_editor on public.recipe_sources
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- ---------------------------------------------------------------------
-- save_recipe_source (web app)
-- ---------------------------------------------------------------------

-- Called by the importers' server actions after a recipe is saved. Admin or
-- editor only, checked first. The recipe must exist. A second call for the
-- same recipe replaces the row (a re-import).
create function public.save_recipe_source(
  p_recipe_id uuid,
  p_kind text,
  p_url text,
  p_content text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- A blank address is stored as null.
  v_url text := nullif(p_url, '');
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_recipe_id is null or p_kind is null or p_content is null
     or pg_catalog.char_length(p_content) not between 1 and 100000
     or p_kind not in ('link', 'paprika', 'instagram', 'shared')
     or (v_url is not null
       and (pg_catalog.char_length(v_url) > 2000 or v_url !~* '^https?://')) then
    raise exception 'recipe source is outside the limits' using errcode = '22023';
  end if;
  if not exists (select 1 from public.recipes as r where r.id = p_recipe_id) then
    raise exception 'recipe not found' using errcode = 'P0002';
  end if;

  insert into public.recipe_sources as s (recipe_id, source_kind, source_url, content)
  values (p_recipe_id, p_kind, v_url, p_content)
  on conflict (recipe_id) do update
  set source_kind = excluded.source_kind,
      source_url = excluded.source_url,
      content = excluded.content,
      captured_at = pg_catalog.now();
end;
$$;
comment on function public.save_recipe_source(uuid, text, text, text) is
  'Stores or replaces the source data of a recipe (a blank address is stored as null). Admin or editor only (42501). 22023 when the kind, the address (http or https, at most 2000), or the content (1 to 100000 characters) is outside the limits; P0002 when the recipe does not exist.';
revoke execute on function public.save_recipe_source(uuid, text, text, text)
  from public, anon, service_role;
grant execute on function public.save_recipe_source(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- recipes_save_source (Add recipes Edge Function)
-- ---------------------------------------------------------------------

-- The share saved one recipe. This stores what it was read from. The device
-- check is the same as every recipes function. The recipe must be new (made
-- in the last ten minutes) so a device cannot overwrite the source of an
-- older recipe. The kind is always 'shared'. Does nothing for a recipe that
-- is not new.
create function public.recipes_save_source(
  device_token_hash text,
  recipe_id uuid,
  source_url text,
  content text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
begin
  if recipe_id is null or content is null
     or pg_catalog.char_length(content) not between 1 and 100000
     or (source_url is not null
       and (pg_catalog.char_length(source_url) > 2000 or source_url !~* '^https?://')) then
    raise exception 'recipe source is outside the limits' using errcode = '22023';
  end if;

  insert into public.recipe_sources as s (recipe_id, source_kind, source_url, content)
  select rec.id, 'shared', recipes_save_source.source_url, recipes_save_source.content
  from public.recipes as rec
  where rec.id = recipes_save_source.recipe_id
    and rec.created_at > pg_catalog.now() - interval '10 minutes'
  on conflict on constraint recipe_sources_pkey do nothing;

  update public.grocery_devices as d
  set last_used_at = pg_catalog.now()
  where d.id = device;
end;
$$;
comment on function public.recipes_save_source(text, uuid, text, text) is
  'For the recipes Edge Function, after it saved a recipe. Checks the device (see recipes_device) and stores the shared source, kind shared, only for a recipe made in the last ten minutes that has none. Otherwise does nothing. Raises SQLSTATE 28000, BR403, or 22023 (outside the limits).';
revoke execute on function public.recipes_save_source(text, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.recipes_save_source(text, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------
-- reset_household_data: also delete the source rows
-- ---------------------------------------------------------------------

-- The definition of 20261126070000_import_runs.sql, unchanged except for one
-- delete of recipe_sources before the recipes. The cascade would remove the
-- rows anyway; the delete keeps the reset explicit. Signature, security
-- definer, search_path, the admin check first, the two advisory locks, the
-- result, and the grants are as in that migration.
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

  -- The source data of imported recipes.
  delete from public.recipe_sources where true;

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
  'Deletes the household''s recipes, their source data, ingredient lines, plan, cooked log, grocery lines and purchases, To fix items, corrections, and the import log, in one transaction (#377, #378, #326). Admins only. Keeps members, devices, settings, preferences, and the ingredient catalog. Returns the number of rows deleted for each kind.';

revoke execute on function public.reset_household_data() from public, anon, service_role;
grant execute on function public.reset_household_data() to authenticated;
