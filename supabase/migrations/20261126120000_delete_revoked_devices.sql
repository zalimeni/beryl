-- Delete revoked devices instead of keeping them (issue #411).
--
-- Revoking a device used to set grocery_devices.revoked_at and keep the
-- row. Now revoking deletes the row. A deleted token is simply not found,
-- so every device lookup answers it as an unknown token (28000, 401).
--
-- What this migration does:
-- - Deletes every row with revoked_at set.
-- - Adds a delete policy and a delete grant on grocery_devices with the
--   same role rules as the update policy: an admin removes any device, an
--   editor removes only the devices that editor added.
-- - Redefines grocery_sync_device() and recipes_device() without the
--   revoked_at test.
-- - Drops the keep-revoked trigger and function, and the revoked_at
--   column (no function, policy, or Edge Function reads it any more).
--
-- Rows that point at a device:
-- - grocery_queue.claimed_device_id and delivered_device_id, and
--   grocery_purchases.device_id: on delete set null. The history stays;
--   the device becomes unknown.
-- - recipes_rate_limits.device_id: on delete cascade. The counters go.
-- - A line claimed by a deleted device keeps status claimed with a null
--   claimed_device_id. grocery_sync_pull_v2() lets any device claim a
--   claimed line whose claimed_device_id is null, so the next pull by
--   any other sync device takes it at once. It does not wait for the 10
--   minute claim expiry.

-- ---------------------------------------------------------------------
-- 1. Delete the revoked rows
-- ---------------------------------------------------------------------

delete from public.grocery_devices where revoked_at is not null;

-- ---------------------------------------------------------------------
-- 2. Delete policy and grant
-- ---------------------------------------------------------------------

create policy grocery_devices_delete_admin_or_issuer on public.grocery_devices
  for delete to authenticated
  using (
    (select public.current_member_role()) = 'admin'
    or (
      (select public.current_member_role()) = 'editor'
      and created_by = (select auth.uid())
    )
  );

grant delete on table public.grocery_devices to authenticated;

-- ---------------------------------------------------------------------
-- 3. Device lookups: no revoked_at test
-- ---------------------------------------------------------------------

-- Same signature, errors, and grants as in 20261122030000_drop_groceries_role.
-- A deleted device is not found and raises 28000.
create or replace function public.grocery_sync_device(device_token_hash text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  found_id uuid;
begin
  if device_token_hash is null or device_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'device not recognised' using errcode = '28000';
  end if;

  select d.id into found_id
  from public.grocery_devices as d
  where d.token_hash = device_token_hash
    and d.purpose = 'sync'
    and exists (select 1 from public.members as m where m.user_id = d.created_by)
  for update of d;

  if found_id is null then
    raise exception 'device not recognised' using errcode = '28000';
  end if;
  return found_id;
end;
$$;
comment on function public.grocery_sync_device(text) is
  'Internal. Returns the id of the sync device with this token hash and locks its row. Raises SQLSTATE 28000 when the hash is malformed or unknown (a deleted device is unknown), when the device is not a sync device, or when the member who issued it is not a member now.';

revoke execute on function public.grocery_sync_device(text)
  from public, anon, authenticated, service_role;

-- Same signature, errors, and grants as in 20261125185310_rename_to_recipes.
create or replace function public.recipes_device(device_token_hash text)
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
  'Internal. Returns the id of the device with this token hash, and locks its row. Raises SQLSTATE 28000 when the hash is malformed or unknown (a deleted device is unknown), and BR403 when the device is not a recipes device or the member who issued it is not a member now.';

revoke execute on function public.recipes_device(text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Drop revoked_at
-- ---------------------------------------------------------------------

drop trigger grocery_devices_keep_revoked on public.grocery_devices;
drop function public.grocery_devices_keep_revoked();

-- Dropping the column drops its select and update grants.
alter table public.grocery_devices drop column revoked_at;

comment on table public.grocery_devices is
  'Devices that may call the grocery-sync and recipes Edge Functions, such as a phone that runs the sync Shortcut. Only the SHA-256 hash of each device token is stored. Removing a device deletes the row and its token stops working at once.';
comment on column public.grocery_devices.purpose is
  'What the device may do: sync (grocery sync only) or recipes (Add recipes only). Picked when the device is added. It cannot be changed: remove the device and add a new one.';
