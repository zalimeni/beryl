-- Add an existing account as a member, by email.
--
-- An admin enters the email of an account that the owner already created
-- in Supabase Auth, and a role. This function finds the account and adds
-- the members row. It replaces the email invite, which needed the secret
-- key. The web app now uses only the publishable key and RLS.
--
-- Security notes:
-- - The admin check runs first, before any read of auth.users. A caller
--   who is not an admin gets the same error whatever the email, so the
--   function cannot be used to probe for accounts.
-- - No dynamic SQL. The email is compared with `=`, never `like`.
-- - The insert uses `on conflict do nothing`, so the function never
--   updates an existing row. It cannot change a member's role, so it
--   cannot demote the last admin.

create function public.add_member_by_email(
  member_email text,
  member_role public.member_role,
  member_display_name text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  target_email text;
  target_id uuid;
  target_confirmed_at timestamptz;
  target_is_anonymous boolean;
  match_count bigint;
  added_id uuid;
begin
  -- Authorize before anything else. Keep this the first statement.
  if (select public.current_member_role()) is distinct from 'admin' then
    raise exception 'only admins can add members'
      using errcode = '42501';
  end if;

  -- Trim spaces, tabs, and line breaks, as the web form does.
  target_email := pg_catalog.lower(pg_catalog.btrim(member_email, E' \t\n\r\f'));
  if target_email is null or target_email = '' then
    raise exception 'enter an email address'
      using errcode = '22023';
  end if;

  if member_role is null then
    raise exception 'choose a role'
      using errcode = '22023';
  end if;

  -- `count(*) over ()` counts every match before `limit 1` applies.
  select u.id, u.email_confirmed_at, coalesce(u.is_anonymous, false), pg_catalog.count(*) over ()
  into target_id, target_confirmed_at, target_is_anonymous, match_count
  from auth.users as u
  where pg_catalog.lower(u.email) = target_email
    and u.deleted_at is null
  limit 1;

  if not found then
    raise exception 'no account has that email'
      using hint = 'Create the account in the Supabase dashboard first.';
  end if;

  if match_count > 1 then
    raise exception 'more than one account has that email'
      using hint = 'Remove the extra account in the Supabase dashboard.';
  end if;

  if target_is_anonymous then
    raise exception 'anonymous accounts cannot be members';
  end if;

  if target_confirmed_at is null then
    raise exception 'that account has not confirmed its email'
      using hint = 'Confirm the email in the Supabase dashboard first.';
  end if;

  insert into public.members (user_id, role, display_name)
  values (
    target_id,
    member_role,
    nullif(pg_catalog.btrim(member_display_name, E' \t\n\r\f'), '')
  )
  on conflict (user_id) do nothing
  returning user_id into added_id;

  if added_id is null then
    raise exception 'that account is already a member'
      using errcode = '23505';
  end if;

  return added_id;
end;
$$;
comment on function public.add_member_by_email(text, public.member_role, text) is
  'Admins only. Adds the confirmed, non-anonymous account with this email (case-insensitive) as a member with the given role. Returns its user id. Never changes an existing member.';

revoke execute on function public.add_member_by_email(text, public.member_role, text)
  from public, anon, service_role;
grant execute on function public.add_member_by_email(text, public.member_role, text)
  to authenticated;
