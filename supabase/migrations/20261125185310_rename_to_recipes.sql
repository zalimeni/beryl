-- Rename the "capture" names to "recipes" (owner decision, 25 Nov).
--
-- The old names were ambiguous. A device may now have the purpose sync
-- (grocery sync) or recipes (Add recipes, the iPhone Shortcut). The
-- Edge Function is renamed to match (supabase/functions/recipes).
--
-- Production has no recipes device yet, so these renames are breaking
-- and need no data move.
--
-- This migration:
--
-- - renames the device_purpose value capture to recipes (ALTER TYPE
--   rewrites nothing; stored rows read as the new value);
-- - renames the attention_kind value capture_incomplete to
--   recipe_incomplete;
-- - renames capture_rate_limits to recipes_rate_limits, with its
--   constraints and index. RLS stays on, with no policy, and the table
--   keeps no grant to any API role;
-- - replaces the five capture_* functions with recipes_* functions of
--   the same signature, body, security definer, empty search_path, and
--   grants (service_role runs the four Edge Function RPCs; recipes_device
--   is internal, with no grant), then drops the old ones.
--
-- plpgsql records no dependency on the functions it calls, so every
-- caller is redefined here: the four RPCs call recipes_device(), and
-- recipes_begin() names recipes_rate_limits. recipes_device() is the
-- latest capture_device() (20261122030000_drop_groceries_role), with the
-- purpose compared with 'recipes'. grocery_sync_device() compares with
-- 'sync' and is unchanged.

-- ---------------------------------------------------------------------
-- Enum values
-- ---------------------------------------------------------------------

alter type public.device_purpose rename value 'capture' to 'recipes';
alter type public.attention_kind rename value 'capture_incomplete' to 'recipe_incomplete';

comment on type public.device_purpose is
  'What a device token may do: sync (the grocery-sync Edge Function only) or recipes (the recipes Edge Function, Add recipes, only).';
comment on column public.grocery_devices.purpose is
  'What the device may do: sync (grocery sync only) or recipes (Add recipes only). Picked when the device is added. It cannot be changed: revoke the device and add a new one.';

-- ---------------------------------------------------------------------
-- recipes_rate_limits
-- ---------------------------------------------------------------------

alter table public.capture_rate_limits rename to recipes_rate_limits;
alter table public.recipes_rate_limits
  rename constraint capture_rate_limits_pkey to recipes_rate_limits_pkey;
alter table public.recipes_rate_limits
  rename constraint capture_rate_limits_device_id_fkey to recipes_rate_limits_device_id_fkey;
alter table public.recipes_rate_limits
  rename constraint capture_rate_limits_request_count_positive to recipes_rate_limits_request_count_positive;

comment on table public.recipes_rate_limits is
  'Add recipes requests per device in the current one-hour window, for the recipes Edge Function. Written only by recipes_begin(). Not readable through the API.';

-- ---------------------------------------------------------------------
-- recipes_device (internal)
-- ---------------------------------------------------------------------

-- A malformed, unknown, or revoked token raises 28000 (401). A sync
-- device, or a device whose issuer is not an admin or editor now, raises
-- BR403.
create function public.recipes_device(device_token_hash text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  found_id uuid;
  found_purpose public.device_purpose;
  found_issuer uuid;
begin
  if device_token_hash is null or device_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'device not recognised' using errcode = '28000';
  end if;

  select d.id, d.purpose, d.created_by into found_id, found_purpose, found_issuer
  from public.grocery_devices as d
  where d.token_hash = device_token_hash
    and d.revoked_at is null
  for update;

  if found_id is null then
    raise exception 'device not recognised' using errcode = '28000';
  end if;

  if found_purpose <> 'recipes'
    or not exists (
      select 1 from public.members as m
      where m.user_id = found_issuer
        and m.role in ('admin', 'editor')
    )
  then
    raise exception 'device may not add recipes' using errcode = 'BR403';
  end if;
  return found_id;
end;
$$;
comment on function public.recipes_device(text) is
  'Internal. Returns the id of the active device with this token hash, and locks its row. Raises SQLSTATE 28000 when the hash is malformed, unknown, or revoked, and BR403 when the device is not a recipes device or the member who issued it is not a member now.';

revoke execute on function public.recipes_device(text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- recipes_begin
-- ---------------------------------------------------------------------

-- 30 requests per device per hour. A refused request raises, which rolls
-- back its own count, so the count stops at the limit.
create function public.recipes_begin(device_token_hash text, source_urls text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  used integer;
  found jsonb;
begin
  insert into public.recipes_rate_limits as r (device_id, window_start, request_count)
  values (device, pg_catalog.now(), 1)
  on conflict (device_id) do update
  set window_start = case
        when r.window_start <= pg_catalog.now() - interval '1 hour' then pg_catalog.now()
        else r.window_start
      end,
      request_count = case
        when r.window_start <= pg_catalog.now() - interval '1 hour' then 1
        else r.request_count + 1
      end
  returning r.request_count into used;

  if used > 30 then
    raise exception 'too many requests from this device' using errcode = '53400';
  end if;

  update public.grocery_devices
  set last_used_at = pg_catalog.now()
  where id = device;

  if source_urls is not null and pg_catalog.cardinality(source_urls) > 8 then
    raise exception 'too many source links' using errcode = '22023';
  end if;

  select pg_catalog.jsonb_build_object('id', rec.id, 'title', rec.title)
  into found
  from public.recipes as rec
  where rec.source_url = any (coalesce(source_urls, '{}'))
  order by rec.updated_at desc, rec.id
  limit 1;

  return pg_catalog.jsonb_build_object('existing', found);
end;
$$;
comment on function public.recipes_begin(text, text[]) is
  'For the recipes Edge Function, before it fetches anything. Checks the device (see recipes_device), counts the request against the limit of 30 per device per hour, records last_used_at, and returns {existing: {id, title} | null}: a saved recipe whose source_url is one of source_urls (at most 8). Raises SQLSTATE 28000, BR403, or 53400 (over the limit).';

revoke execute on function public.recipes_begin(text, text[])
  from public, anon, authenticated;
grant execute on function public.recipes_begin(text, text[]) to service_role;

-- ---------------------------------------------------------------------
-- recipes_catalog
-- ---------------------------------------------------------------------

-- Volatile, because the device check locks the device row.
create function public.recipes_catalog(device_token_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid;
  catalog jsonb;
begin
  device := public.recipes_device(device_token_hash);

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', c.id,
           'name', c.name,
           'aliases', coalesce((
             select pg_catalog.jsonb_agg(a.alias order by a.alias)
             from public.ingredient_aliases as a
             where a.canonical_ingredient_id = c.id
           ), '[]'::jsonb)
         ) order by c.name, c.id), '[]'::jsonb)
  into catalog
  from public.canonical_ingredients as c;

  return catalog;
end;
$$;
comment on function public.recipes_catalog(text) is
  'For the recipes Edge Function. Checks the device (see recipes_device) and returns the ingredient catalog as [{id, name, aliases: [text]}], ordered by name, for matching ingredient lines. Raises SQLSTATE 28000 or BR403.';

revoke execute on function public.recipes_catalog(text)
  from public, anon, authenticated;
grant execute on function public.recipes_catalog(text) to service_role;

-- ---------------------------------------------------------------------
-- recipes_save_recipe
-- ---------------------------------------------------------------------

-- Only six recipe keys are read. Status is always To try and the recipe is
-- never marked reviewed, whatever the input says. The limits repeat the
-- recipe editor's, so a bug in the function cannot store more.
create function public.recipes_save_recipe(
  device_token_hash text,
  recipe jsonb,
  ingredients jsonb,
  partial boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  fields record;
  found_id uuid;
  found_title text;
  saved_id uuid;
begin
  if recipe is null or pg_catalog.jsonb_typeof(recipe) <> 'object' then
    raise exception 'recipe must be a json object' using errcode = '22023';
  end if;
  if ingredients is null or pg_catalog.jsonb_typeof(ingredients) <> 'array'
     or pg_catalog.jsonb_array_length(ingredients) > 300 then
    raise exception 'ingredients must be a json array of at most 300 lines'
      using errcode = '22023';
  end if;

  select r.* into fields
  from pg_catalog.jsonb_to_record(recipe) as r(
    title text,
    source_name text,
    source_url text,
    servings integer,
    active_minutes integer,
    steps text[]
  );

  if fields.title is null or fields.title !~ '\S' or pg_catalog.char_length(fields.title) > 200
     or pg_catalog.char_length(fields.source_name) > 200
     or pg_catalog.char_length(fields.source_url) > 2000
     or (fields.source_url is not null and fields.source_url !~* '^https?://')
     or fields.servings not between 1 and 1000
     or fields.active_minutes not between 0 and 10080
     or pg_catalog.cardinality(fields.steps) > 1000
     or pg_catalog.char_length(pg_catalog.array_to_string(fields.steps, '')) > 20000 then
    raise exception 'recipe is outside the limits' using errcode = '22023';
  end if;

  -- A recipe with the same source link is already saved: keep it.
  if fields.source_url is not null then
    select rec.id, rec.title into found_id, found_title
    from public.recipes as rec
    where rec.source_url = fields.source_url
    order by rec.updated_at desc, rec.id
    limit 1;
    if found_id is not null then
      return pg_catalog.jsonb_build_object('id', found_id, 'title', found_title, 'already', true);
    end if;
  end if;

  -- The same save path as every other import. save_recipe runs as the
  -- caller, which here is this function's owner.
  saved_id := public.save_recipe(
    pg_catalog.jsonb_build_object(
      'title', fields.title,
      'source_name', fields.source_name,
      'source_url', fields.source_url,
      'servings', fields.servings,
      'active_minutes', fields.active_minutes,
      'steps', pg_catalog.to_jsonb(coalesce(fields.steps, '{}'::text[])),
      'status', 'to_try',
      'reviewed', false
    ),
    ingredients
  );

  -- The same flag as the URL import for a page that showed only a preview.
  if coalesce(partial, false) then
    insert into public.attention_items (kind, summary, detail, recipe_id, created_by)
    values (
      'recipe_incomplete',
      'Recipe may be incomplete: the site shows only a preview.',
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'reason', 'preview-only',
        'url', fields.source_url
      )),
      saved_id,
      null
    );
  end if;

  update public.grocery_devices
  set last_used_at = pg_catalog.now()
  where id = device;

  return pg_catalog.jsonb_build_object('id', saved_id, 'title', fields.title, 'already', false);
end;
$$;
comment on function public.recipes_save_recipe(text, jsonb, jsonb, boolean) is
  'For the recipes Edge Function. Checks the device (see recipes_device). When a recipe with the same source_url is saved, returns it with already true and changes nothing. Otherwise saves a new recipe through save_recipe() from the keys title, source_name, source_url, servings, active_minutes, and steps only, as To try and not reviewed, with the given ingredient rows (at most 300), and adds a recipe_incomplete To fix item when partial is true. Returns {id, title, already}. Raises SQLSTATE 28000, BR403, or 22023 (outside the limits).';

revoke execute on function public.recipes_save_recipe(text, jsonb, jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.recipes_save_recipe(text, jsonb, jsonb, boolean)
  to service_role;

-- ---------------------------------------------------------------------
-- recipes_record_failure
-- ---------------------------------------------------------------------

-- The shared text is untrusted. It is stored as a JSON string in detail,
-- and the To fix page shows detail as plain text.
create function public.recipes_record_failure(
  device_token_hash text,
  url text,
  reason text,
  summary text,
  shared_text text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
begin
  if url is null or url !~* '^https?://' or pg_catalog.char_length(url) > 2000
     or reason is null or reason !~ '^[a-z0-9-]{1,40}$'
     or summary is null or summary !~ '\S' or pg_catalog.char_length(summary) > 300
     or pg_catalog.char_length(shared_text) > 10000 then
    raise exception 'failure is outside the limits' using errcode = '22023';
  end if;

  update public.grocery_devices
  set last_used_at = pg_catalog.now()
  where id = device;

  -- One open item per link is enough.
  if exists (
    select 1
    from public.attention_items as ai
    where ai.kind = 'import_failed'
      and ai.resolved_at is null
      and ai.detail ->> 'url' = url
  ) then
    return pg_catalog.jsonb_build_object('recorded', false);
  end if;

  insert into public.attention_items (kind, summary, detail, created_by)
  values (
    'import_failed',
    summary,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'url', url,
      'reason', reason,
      'source', 'share',
      'text', nullif(pg_catalog.btrim(shared_text), '')
    )),
    null
  );
  return pg_catalog.jsonb_build_object('recorded', true);
end;
$$;
comment on function public.recipes_record_failure(text, text, text, text, text) is
  'For the recipes Edge Function. Checks the device (see recipes_device) and adds an open import_failed To fix item with detail {url, reason, source: "share", text}, unless an open import_failed item already has that url. Returns {recorded}. Raises SQLSTATE 28000, BR403, or 22023 (outside the limits).';

revoke execute on function public.recipes_record_failure(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.recipes_record_failure(text, text, text, text, text)
  to service_role;

-- ---------------------------------------------------------------------
-- Drop the old functions
-- ---------------------------------------------------------------------

drop function public.capture_begin(text, text[]);
drop function public.capture_catalog(text);
drop function public.capture_save_recipe(text, jsonb, jsonb, boolean);
drop function public.capture_record_failure(text, text, text, text, text);
drop function public.capture_device(text);
