-- Household time zone, so "today" means the household's calendar day.
--
-- Notes expire at the end of their last day. Until now the database decided
-- that with current_date, which is UTC on Supabase, so a note could drop off
-- hours early or late. This migration adds a time zone setting and a
-- function that returns the household's local date. The active notes view
-- uses it. Later date logic (plans, the cooked log) should call it too.
--
-- The migration ships no time zone: null means UTC. See docs/preferences.md.

-- ---------------------------------------------------------------------
-- household_settings.timezone
-- ---------------------------------------------------------------------

alter table public.household_settings add column timezone text;

-- Check constraints must be immutable, and the list of time zones is not
-- (it is system data that can change with the server's time zone database).
-- So the name is checked by a trigger below. These two checks only keep the
-- value sane.
alter table public.household_settings
  add constraint household_settings_timezone_not_blank
    check (timezone ~ '\S'),
  add constraint household_settings_timezone_length
    check (char_length(timezone) <= 64);

comment on column public.household_settings.timezone is
  'IANA time zone name used to decide the household''s local calendar date, in the form ''Area/City'' or ''UTC''. Null means UTC. Must be a name in pg_catalog.pg_timezone_names, checked by a trigger.';

-- ---------------------------------------------------------------------
-- Trigger: the name must be a real time zone
-- ---------------------------------------------------------------------

-- Row triggers run before check constraints, so a blank or very long name
-- reaches this function first and gets the same clear message. An update
-- that leaves the value unchanged is not checked again, so a zone that a
-- later time zone database drops cannot block changes to other settings.
create function public.household_settings_check_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.timezone is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.timezone is not distinct from old.timezone then
    return new;
  end if;
  if not exists (
    select 1 from pg_catalog.pg_timezone_names as zone where zone.name = new.timezone
  ) then
    raise exception 'unknown time zone name: %', new.timezone
      using errcode = '22023',
            hint = 'Use an IANA time zone name in the form Area/City, or UTC.';
  end if;
  return new;
end;
$$;
comment on function public.household_settings_check_timezone() is
  'Trigger function that rejects a household time zone that is not in pg_catalog.pg_timezone_names. A null time zone is allowed.';

revoke execute on function public.household_settings_check_timezone()
  from public, anon, authenticated, service_role;

create trigger household_settings_check_timezone
  before insert or update of timezone on public.household_settings
  for each row execute function public.household_settings_check_timezone();

-- ---------------------------------------------------------------------
-- household_today(): the household's local calendar date
-- ---------------------------------------------------------------------

-- security invoker: the function reads household_settings with the caller's
-- rights, so row-level security applies. Only admins and editors can read
-- the settings row. For any other caller the subquery finds no row and the
-- result is the UTC date.
create function public.household_today()
returns date
language sql
stable
security invoker
set search_path = ''
as $$
  select (
    now() at time zone coalesce((select timezone from public.household_settings), 'UTC')
  )::date;
$$;
comment on function public.household_today() is
  'The current calendar date in the household time zone, or in UTC when no time zone is set. Runs as the caller (security invoker), so a caller who cannot read household_settings, such as the groceries role, gets the UTC date.';

-- The view below calls it as the caller, so the roles that read the view
-- need execute. anon never reaches the view.
revoke execute on function public.household_today() from public, anon;
grant execute on function public.household_today() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- View: active notes use the household date
-- ---------------------------------------------------------------------

-- create or replace keeps the view's owner, comment, and privileges. The
-- columns are unchanged. security_invoker stays on, so the view still runs
-- with the caller's rights and row-level security on preference_notes
-- still applies.
create or replace view public.active_preference_notes
with (security_invoker = true) as
  select id, note_text, expires_on, created_by, created_at, updated_at
  from public.preference_notes
  where expires_on >= public.household_today();

comment on view public.active_preference_notes is
  'Notes that have not expired: expires_on is today or later, where today is the household date (see household_today()). Subject to the same row-level security as preference_notes.';

-- Say the privileges again, as the earlier migration did, so this file
-- shows the full set. anon gets nothing.
revoke all on table public.active_preference_notes from anon, authenticated, service_role;
grant select on table public.active_preference_notes to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Column privileges
-- ---------------------------------------------------------------------

-- Same as the other settings columns: signed-in users and the secret key
-- may update it. Row-level security still limits the update to admins and
-- editors. Select is already granted on the whole table.
grant update (timezone) on table public.household_settings to authenticated, service_role;
