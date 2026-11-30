-- Connector status: when did this person last use the Claude connector?
--
-- The `mcp` Edge Function calls connector_touch() with the person's own
-- token, after it has verified the token. The function records only a
-- timestamp, one row per person. The Fix with Claude hint on the web app
-- reads it through connector_status() to say whether Claude is connected.
--
-- - connector_usage: one row per person. RLS is on and no API role has a
--   table right, so the two functions below are the only way in or out.
-- - connector_touch(): security definer, takes no user id. It uses
--   auth.uid() from the caller's token, so a caller can only record
--   themselves. It writes at most once every 10 minutes per person, and
--   only for a household member.
-- - connector_status(): the caller's own last_used_at, or null.
--
-- Only authenticated may execute the functions. service_role gets nothing.

create table public.connector_usage (
  user_id uuid not null,
  last_used_at timestamptz not null,
  constraint connector_usage_pkey primary key (user_id),
  constraint connector_usage_user_fkey
    foreign key (user_id) references auth.users (id) on delete cascade
);
comment on table public.connector_usage is
  'When each person last used the Claude connector. A timestamp only; no tokens, no tool names. Written by connector_touch().';

alter table public.connector_usage enable row level security;
revoke all on table public.connector_usage from anon, authenticated, service_role;

create function public.connector_touch()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.connector_usage as u (user_id, last_used_at)
  select (select auth.uid()), now()
  where (select auth.uid()) is not null
    and (select public.current_member_role()) is not null
  on conflict (user_id) do update
    set last_used_at = excluded.last_used_at
    where u.last_used_at < now() - interval '10 minutes';
$$;
comment on function public.connector_touch() is
  'Records that the caller used the Claude connector. Takes the person from the token. Writes at most once every 10 minutes, and only for a household member.';

revoke execute on function public.connector_touch() from public, anon, service_role;
grant execute on function public.connector_touch() to authenticated;

create function public.connector_status()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select u.last_used_at
  from public.connector_usage as u
  where u.user_id = (select auth.uid());
$$;
comment on function public.connector_status() is
  'When the caller last used the Claude connector, or null if never.';

revoke execute on function public.connector_status() from public, anon, service_role;
grant execute on function public.connector_status() to authenticated;
