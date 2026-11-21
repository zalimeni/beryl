-- Give each device a role, picked when it is added (issue #268).
--
-- Until now a device token could add recipes through the capture Edge
-- Function whenever the member who issued it was an admin or an editor.
-- So a token made for the grocery Shortcut on a shared phone had more
-- power than its name suggests. Now each device has its own role, picked
-- in More > Devices when the device is added, the same way a member's
-- role is picked on invite.
--
-- This migration adds:
--
-- - grocery_devices.role: a member_role. Admin is never allowed for a
--   device. Existing devices get groceries.
-- - grocery_devices_cap_role(): a trigger that refuses a device whose role
--   is above the current role of the member who adds it. A device with no
--   issuing member may only be groceries.
-- - grocery_device_effective_role(): internal; the lower of the device's
--   role and its issuer's current role, or null when the issuer is not a
--   member now.
-- - capture_device(), redefined: refuses (BR403) unless the effective
--   role is editor or higher.
--
-- grocery-sync is unchanged: grocery_sync_device() accepts a device of
-- any role.
--
-- Who may add devices is unchanged: only admins (policy
-- grocery_devices_insert_admin). The cap in the trigger still holds if
-- that policy is ever widened.

-- ---------------------------------------------------------------------
-- grocery_devices.role
-- ---------------------------------------------------------------------

alter table public.grocery_devices
  add column role public.member_role not null default 'groceries',
  add constraint grocery_devices_role_not_admin check (role <> 'admin');

comment on column public.grocery_devices.role is
  'What the device may do: groceries (grocery sync only) or editor (grocery sync and adding recipes from the share sheet). Never admin. Picked when the device is added, and never above the role of the member who adds it. On each call the device acts with the lower of this role and its issuer''s current role.';
comment on column public.grocery_devices.created_by is
  'Member who issued the device. Null when the user is deleted.';

-- ---------------------------------------------------------------------
-- Cap: a device's role is never above its issuer's role
-- ---------------------------------------------------------------------

-- member_role is declared admin, editor, groceries, so a smaller value is
-- a higher role. The trigger reads members as the owner, because RLS on
-- members may hide the issuer's row from the caller.
--
-- It fires on insert and on a change of role. It does not fire when only
-- created_by changes, so deleting the issuer (which sets created_by to
-- null) still works. The API cannot set created_by or change role.
create function public.grocery_devices_cap_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  issuer_role public.member_role;
begin
  select m.role into issuer_role
  from public.members as m
  where m.user_id = new.created_by;

  if new.role < coalesce(issuer_role, 'groceries'::public.member_role) then
    raise exception 'a device role cannot be above the role of the member who adds it'
      using errcode = '42501',
            hint = 'Pick the groceries role, or ask an admin to add the device.';
  end if;
  return new;
end;
$$;
comment on function public.grocery_devices_cap_role() is
  'Trigger function that refuses a device whose role is above the current role of the member in created_by. A device with no issuing member may only be groceries. Raises SQLSTATE 42501.';

revoke execute on function public.grocery_devices_cap_role()
  from public, anon, authenticated, service_role;

create trigger grocery_devices_cap_role
  before insert or update of role on public.grocery_devices
  for each row execute function public.grocery_devices_cap_role();

-- ---------------------------------------------------------------------
-- grocery_device_effective_role (internal)
-- ---------------------------------------------------------------------

-- The lower of the two roles is the greater enum value. A device whose
-- issuer is not a member now (removed, or deleted) has no role.
create function public.grocery_device_effective_role(device uuid)
returns public.member_role
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(d.role, m.role)
  from public.grocery_devices as d
  join public.members as m on m.user_id = d.created_by
  where d.id = device;
$$;
comment on function public.grocery_device_effective_role(uuid) is
  'Internal. The role a device acts with now: the lower of grocery_devices.role and the current role of the member who issued it. Null when the device is unknown or its issuer is not a member now.';

revoke execute on function public.grocery_device_effective_role(uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- capture_device, redefined
-- ---------------------------------------------------------------------

-- Same signature, errors, and grants as in 20261121170000_capture_share.
-- Only the role check changes: the effective role, not the issuer's role
-- alone, must be editor or higher.
create or replace function public.capture_device(device_token_hash text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.grocery_sync_device(device_token_hash);
  effective public.member_role := public.grocery_device_effective_role(device);
begin
  if effective is null or effective not in ('admin', 'editor') then
    raise exception 'device may not add recipes' using errcode = 'BR403';
  end if;
  return device;
end;
$$;
comment on function public.capture_device(text) is
  'Internal. Returns the id of the active device with this token hash, and locks its row. Raises SQLSTATE 28000 when the hash is malformed, unknown, or revoked, and BR403 when the device''s effective role (see grocery_device_effective_role) is not editor or higher.';

revoke execute on function public.capture_device(text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------

-- Admins pick the role when they add a device, and see it in the list.
-- It cannot be changed later: revoke the device and add a new one.
grant select (role) on table public.grocery_devices to authenticated;
grant insert (role) on table public.grocery_devices to authenticated;
