-- Share a recipe by link (issue #282).
--
-- A member makes an anonymous link to one recipe. Anyone with the link sees
-- a read-only page, with no sign-in. The link lives until a member stops
-- sharing it. Only a recipe with an active link is public, and only through
-- its link. See docs/sharing.md.
--
-- This migration adds:
--
-- - recipe_share_links: one row per link. It holds only the SHA-256 hash of
--   the token, never the token. The web app makes the token (32 random
--   bytes) and sends the hash, so the token never reaches the database.
--   There is no expires_at: the owner chose "no expiry, revoke only".
--   At most one link per recipe is active (a partial unique index).
-- - share_lookup_limits: counters for failed lookups, per client and in
--   total, in a one-hour window.
-- - create_recipe_share_link(): admin or editor. Revokes the recipe's
--   active link, if any, and adds a new one. This is both "Share" and
--   "Make a new link".
-- - revoke_recipe_share_link(): admin or editor. "Stop sharing".
-- - shared_recipe(): the only function anon may run. It takes the hash of
--   a token and returns the allowed fields of one shared recipe, or null.
--
-- Errors: 42501 when the caller is not an admin or an editor, P0002 when
-- the recipe does not exist, 22023 for a malformed hash.

-- ---------------------------------------------------------------------
-- recipe_share_links
-- ---------------------------------------------------------------------

create table public.recipe_share_links (
  id uuid not null default gen_random_uuid(),
  recipe_id uuid not null,
  token_hash text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint recipe_share_links_pkey primary key (id),
  constraint recipe_share_links_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete cascade,
  constraint recipe_share_links_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint recipe_share_links_token_hash_key unique (token_hash),
  constraint recipe_share_links_token_hash_hex
    check (token_hash ~ '^[0-9a-f]{64}$')
);

-- One active link for each recipe. A revoked row stays, as a record.
create unique index recipe_share_links_one_active
  on public.recipe_share_links (recipe_id)
  where revoked_at is null;

comment on table public.recipe_share_links is
  'Anonymous share links, one row per link. Holds the SHA-256 hash of the token, never the token. A link is active while revoked_at is null. Written only by create_recipe_share_link() and revoke_recipe_share_link().';
comment on column public.recipe_share_links.token_hash is
  'Lowercase hex SHA-256 of the token. The token is 32 random bytes made by the web app. Never readable through the API.';
comment on column public.recipe_share_links.created_by is
  'The member who made the link. Never shown on the shared page. Not readable through the API.';
comment on column public.recipe_share_links.revoked_at is
  'When sharing stopped, or the link was replaced. Null while the link is active.';

alter table public.recipe_share_links enable row level security;

-- Members who may edit recipes may see which recipes are shared. They read
-- only these columns: never the hash, never who made the link.
revoke all on table public.recipe_share_links from anon, authenticated, service_role;
grant select (id, recipe_id, created_at, revoked_at)
  on public.recipe_share_links to authenticated;

create policy recipe_share_links_select_admin_editor on public.recipe_share_links
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- ---------------------------------------------------------------------
-- share_lookup_limits
-- ---------------------------------------------------------------------

-- Bucket 'all' counts every failed lookup. Bucket 'ip:<sha256 of the client
-- address>' counts one client's. Only failures are counted. The client
-- address is stored as a hash, so the table holds no address.
create table public.share_lookup_limits (
  bucket text not null,
  window_start timestamptz not null,
  failures integer not null,
  constraint share_lookup_limits_pkey primary key (bucket),
  constraint share_lookup_limits_failures_positive check (failures >= 1)
);
create index share_lookup_limits_window_start on public.share_lookup_limits (window_start);

comment on table public.share_lookup_limits is
  'Failed share-link lookups in the current one-hour window, per client (hash of the address) and in total. Written only by shared_recipe(). Not readable through the API.';

alter table public.share_lookup_limits enable row level security;
revoke all on table public.share_lookup_limits from anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- create_recipe_share_link
-- ---------------------------------------------------------------------

create function public.create_recipe_share_link(recipe uuid, token_hash text)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  made timestamptz := pg_catalog.now();
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'only an admin or an editor can share a recipe'
      using errcode = '42501';
  end if;
  if token_hash is null or token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'token_hash must be 64 lowercase hex characters'
      using errcode = '22023';
  end if;

  -- Lock the recipe row so two people sharing at once do not collide on the
  -- one-active-link index.
  perform 1 from public.recipes as r where r.id = recipe for update;
  if not found then
    raise exception 'recipe not found' using errcode = 'P0002';
  end if;

  update public.recipe_share_links as l
  set revoked_at = made
  where l.recipe_id = recipe and l.revoked_at is null;

  insert into public.recipe_share_links (recipe_id, token_hash, created_by, created_at)
  values (recipe, token_hash, (select auth.uid()), made);

  return made;
end;
$$;
comment on function public.create_recipe_share_link(uuid, text) is
  'Admin or editor. Revokes the recipe''s active share link, if any, and adds a new one with this token hash (64 lowercase hex characters). Returns when the new link was made. Raises 42501, P0002 (no such recipe), or 22023 (malformed hash).';

revoke execute on function public.create_recipe_share_link(uuid, text)
  from public, anon, service_role;
grant execute on function public.create_recipe_share_link(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- revoke_recipe_share_link
-- ---------------------------------------------------------------------

create function public.revoke_recipe_share_link(recipe uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  stopped integer;
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'only an admin or an editor can stop sharing a recipe'
      using errcode = '42501';
  end if;

  update public.recipe_share_links as l
  set revoked_at = pg_catalog.now()
  where l.recipe_id = recipe and l.revoked_at is null;
  get diagnostics stopped = row_count;
  return stopped > 0;
end;
$$;
comment on function public.revoke_recipe_share_link(uuid) is
  'Admin or editor. Stops sharing: revokes the recipe''s active link. Takes effect at once. Returns true when a link was active.';

revoke execute on function public.revoke_recipe_share_link(uuid)
  from public, anon, service_role;
grant execute on function public.revoke_recipe_share_link(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- shared_recipe
-- ---------------------------------------------------------------------

-- The only function anon may run. It takes the SHA-256 hash of the token,
-- never the token: the web server hashes whatever text arrived, so the
-- token never reaches the database. It gives the same answer, null, for an
-- unknown hash, a revoked one, a malformed one (not 64 lowercase hex
-- characters: an ordinary miss, counted, no error), and a refused one, and
-- the first three take the same steps: look the hash up, count one failure.
-- A refused lookup is refused before the hash is looked at.
--
-- client_ip is passed in by the web server, from the platform's trusted
-- header. The publishable key is public, so a caller who talks to the
-- database directly can send any value. The per-client limit is therefore
-- advisory. Guessing a 256-bit token is not feasible at any rate, so that is
-- acceptable. The binding per-client limit is a Vercel Firewall rule. See
-- docs/sharing.md.
--
-- The address is cast to inet (a bad value goes to the 'unknown' bucket),
-- bucketed by /64 for IPv6 and /32 for IPv4, and stored as a hash (hashed,
-- not anonymised: a plain SHA-256 of an address can be reversed).
--
-- Limits, per one-hour window:
-- - 20 failures per client bucket. At the limit that client's lookups are
--   refused, valid or not.
-- - 10000 counted failures in total. The total NEVER refuses. At the cap the
--   lookup still runs and returns hits, and no counter row is written, so
--   the single 'all' row stops being a hot spot and the table cannot grow.
create function public.shared_recipe(token_hash text, client_ip text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash text := case when token_hash ~ '^[0-9a-f]{64}$' then token_hash end;
  v_inet inet;
  v_bucket text;
  v_ip text;
  v_now timestamptz := pg_catalog.now();
  v_blocked boolean;
  v_over_cap boolean;
  v_result jsonb;
begin
  begin
    v_inet := pg_catalog.left(coalesce(client_ip, ''), 100)::inet;
  exception when others then
    v_inet := null;
  end;
  v_bucket := case
    when v_inet is null then 'unknown'
    else pg_catalog.host(pg_catalog.network(
           pg_catalog.set_masklen(v_inet, case pg_catalog.family(v_inet) when 6 then 64 else 32 end)))
  end;
  v_ip := 'ip:' || pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_bucket, 'UTF8')), 'hex');

  select exists (
    select 1 from public.share_lookup_limits as b
    where b.bucket = v_ip and b.failures >= 20
      and b.window_start > v_now - interval '1 hour')
  into v_blocked;
  if v_blocked then
    return null;
  end if;

  select pg_catalog.jsonb_build_object(
           'title', r.title,
           'source_name', r.source_name,
           'source_url', case when r.source_url ~* '^https?://' then r.source_url end,
           'servings', r.servings,
           'active_minutes', r.active_minutes,
           'unattended_minutes', r.unattended_minutes,
           'tags', pg_catalog.to_jsonb(r.tags),
           'steps', pg_catalog.to_jsonb(r.steps),
           'notes', r.notes,
           'ingredients', coalesce((
             select pg_catalog.jsonb_agg(
                      pg_catalog.jsonb_build_object('section', i.section, 'text', i.original_text)
                      order by i.position, i.id)
             from public.recipe_ingredients as i
             where i.recipe_id = r.id
           ), '[]'::jsonb))
  into v_result
  from public.recipe_share_links as l
  join public.recipes as r on r.id = l.recipe_id
  where l.token_hash = v_hash
    and l.revoked_at is null;

  if v_result is not null then
    return v_result;
  end if;

  -- A miss. Over the total cap, write nothing.
  select exists (
    select 1 from public.share_lookup_limits as b
    where b.bucket = 'all' and b.failures >= 10000
      and b.window_start > v_now - interval '1 hour')
  into v_over_cap;
  if v_over_cap then
    return null;
  end if;

  delete from public.share_lookup_limits as s
  where s.bucket <> 'all' and s.window_start <= v_now - interval '1 hour';

  insert into public.share_lookup_limits as s (bucket, window_start, failures)
  values ('all', v_now, 1), (v_ip, v_now, 1)
  on conflict (bucket) do update
  set window_start = case
        when s.window_start <= v_now - interval '1 hour' then v_now
        else s.window_start
      end,
      failures = case
        when s.window_start <= v_now - interval '1 hour' then 1
        else s.failures + 1
      end;
  return null;
end;
$$;
comment on function public.shared_recipe(text, text) is
  'For the public share page. Takes the SHA-256 hex hash of the token (never the token) and returns the shared recipe''s allowed fields: title, source_name, source_url, servings, active_minutes, unattended_minutes, tags, steps, notes, and ingredients [{section, text}]. No ids, no status, no member names. Returns null for an unknown, revoked, or malformed hash, and for a refused lookup. Counts failed lookups per client bucket (20 an hour; the client address is cast to inet and bucketed by /64 or /32) and refuses that client at the limit. The total (10000 an hour) never refuses: over it, lookups still work and no counter is written.';

revoke execute on function public.shared_recipe(text, text)
  from public, authenticated, service_role;
grant execute on function public.shared_recipe(text, text) to anon;
