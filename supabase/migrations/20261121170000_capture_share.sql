-- Share a recipe link to Beryl from the iPhone share sheet (issue #252).
--
-- A share-sheet Shortcut posts the shared link, and any copied text, to the
-- capture Edge Function with a device token. The function reads the recipe
-- and saves it through the four functions below. They follow the
-- grocery-sync pattern: only service_role (the Edge Function, with the
-- secret key) may run them, they take the SHA-256 hash of the device token,
-- and they run as their owner after checking it.
--
-- Devices are the existing grocery_devices: More > Devices in the app.
-- A device may capture only while the member who issued it is an admin or
-- an editor. A device issued by a member who is now in the groceries role,
-- or who has left, is refused. The role is read on every call.
--
-- This migration adds:
--
-- - capture_rate_limits: a per-device request count in a one-hour window.
-- - capture_device(): internal; checks the hash and the issuer's role.
-- - capture_begin(): checks the device, counts the request against the
--   limit, and returns a saved recipe that already has the shared link.
-- - capture_catalog(): the ingredient catalog, for matching lines.
-- - capture_save_recipe(): saves a recipe as To try, not reviewed, through
--   save_recipe(), unless one with the same source link is saved.
-- - capture_record_failure(): adds a "To fix" item for a link with no
--   recipe, with the link and the shared text.
--
-- Errors the Edge Function maps: 28000 (device not recognised: 401),
-- BR403 (issuer not an admin or editor: 403), 53400 (rate limit: 429),
-- 22023 (a recipe outside the limits: kept as a To fix item; any other
-- malformed input: 500, since the function builds the input).
--
-- BR403 is a custom SQLSTATE that Postgres does not use. The role refusal
-- has its own code so that an ordinary 42501 (permission denied, from a
-- missing grant) is never mistaken for it and shown as "ask an admin".

-- ---------------------------------------------------------------------
-- capture_rate_limits
-- ---------------------------------------------------------------------

create table public.capture_rate_limits (
  device_id uuid not null,
  window_start timestamptz not null,
  request_count integer not null,
  constraint capture_rate_limits_pkey primary key (device_id),
  constraint capture_rate_limits_device_id_fkey
    foreign key (device_id) references public.grocery_devices (id) on delete cascade,
  constraint capture_rate_limits_request_count_positive
    check (request_count >= 1)
);

comment on table public.capture_rate_limits is
  'Share requests per device in the current one-hour window, for the capture Edge Function. Written only by capture_begin(). Not readable through the API.';
comment on column public.capture_rate_limits.window_start is
  'When the current window began. A request an hour or more later starts a new window.';
comment on column public.capture_rate_limits.request_count is
  'Requests counted in the current window, including refused ones up to the limit.';

alter table public.capture_rate_limits enable row level security;

-- No policies: no API role reads or writes it. The functions below run as
-- the owner.
revoke all on table public.capture_rate_limits from anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- capture_device (internal)
-- ---------------------------------------------------------------------

-- Returns the active device id. Raises 28000 for a malformed, unknown, or
-- revoked hash (via grocery_sync_device, which also locks the device row),
-- and BR403 when the member who issued the device is not now an admin or
-- an editor.
create function public.capture_device(device_token_hash text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.grocery_sync_device(device_token_hash);
  issuer_role public.member_role;
begin
  select m.role into issuer_role
  from public.grocery_devices as d
  join public.members as m on m.user_id = d.created_by
  where d.id = device;

  if issuer_role is null or issuer_role not in ('admin', 'editor') then
    raise exception 'device may not add recipes' using errcode = 'BR403';
  end if;
  return device;
end;
$$;
comment on function public.capture_device(text) is
  'Internal. Returns the id of the active device with this token hash, and locks its row. Raises SQLSTATE 28000 when the hash is malformed, unknown, or revoked, and BR403 when the member who issued the device is not now an admin or an editor.';

revoke execute on function public.capture_device(text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- capture_begin
-- ---------------------------------------------------------------------

-- 30 requests per device per hour. A refused request raises, which rolls
-- back its own count, so the count stops at the limit.
create function public.capture_begin(device_token_hash text, source_urls text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.capture_device(device_token_hash);
  used integer;
  found jsonb;
begin
  insert into public.capture_rate_limits as r (device_id, window_start, request_count)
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
    raise exception 'too many captures from this device' using errcode = '53400';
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
comment on function public.capture_begin(text, text[]) is
  'For the capture Edge Function, before it fetches anything. Checks the device (see capture_device), counts the request against the limit of 30 per device per hour, records last_used_at, and returns {existing: {id, title} | null}: a saved recipe whose source_url is one of source_urls (at most 8). Raises SQLSTATE 28000, BR403, or 53400 (over the limit).';

revoke execute on function public.capture_begin(text, text[])
  from public, anon, authenticated;
grant execute on function public.capture_begin(text, text[]) to service_role;

-- ---------------------------------------------------------------------
-- capture_catalog
-- ---------------------------------------------------------------------

-- Volatile, because the device check locks the device row.
create function public.capture_catalog(device_token_hash text)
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
  device := public.capture_device(device_token_hash);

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
comment on function public.capture_catalog(text) is
  'For the capture Edge Function. Checks the device (see capture_device) and returns the ingredient catalog as [{id, name, aliases: [text]}], ordered by name, for matching ingredient lines. Raises SQLSTATE 28000 or BR403.';

revoke execute on function public.capture_catalog(text)
  from public, anon, authenticated;
grant execute on function public.capture_catalog(text) to service_role;

-- ---------------------------------------------------------------------
-- capture_save_recipe
-- ---------------------------------------------------------------------

-- Only six recipe keys are read. Status is always To try and the recipe is
-- never marked reviewed, whatever the input says. The limits repeat the
-- recipe editor's, so a bug in the function cannot store more.
create function public.capture_save_recipe(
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
  device uuid := public.capture_device(device_token_hash);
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
      'capture_incomplete',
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
comment on function public.capture_save_recipe(text, jsonb, jsonb, boolean) is
  'For the capture Edge Function. Checks the device (see capture_device). When a recipe with the same source_url is saved, returns it with already true and changes nothing. Otherwise saves a new recipe through save_recipe() from the keys title, source_name, source_url, servings, active_minutes, and steps only, as To try and not reviewed, with the given ingredient rows (at most 300), and adds a capture_incomplete To fix item when partial is true. Returns {id, title, already}. Raises SQLSTATE 28000, BR403, or 22023 (outside the limits).';

revoke execute on function public.capture_save_recipe(text, jsonb, jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.capture_save_recipe(text, jsonb, jsonb, boolean)
  to service_role;

-- ---------------------------------------------------------------------
-- capture_record_failure
-- ---------------------------------------------------------------------

-- The shared text is untrusted. It is stored as a JSON string in detail,
-- and the To fix page shows detail as plain text.
create function public.capture_record_failure(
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
  device uuid := public.capture_device(device_token_hash);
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
comment on function public.capture_record_failure(text, text, text, text, text) is
  'For the capture Edge Function. Checks the device (see capture_device) and adds an open import_failed To fix item with detail {url, reason, source: "share", text}, unless an open import_failed item already has that url. Returns {recorded}. Raises SQLSTATE 28000, BR403, or 22023 (outside the limits).';

revoke execute on function public.capture_record_failure(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.capture_record_failure(text, text, text, text, text)
  to service_role;
