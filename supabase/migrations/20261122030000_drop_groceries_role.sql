-- Drop the groceries member role; give each device a purpose (issue #303).
--
-- The owner decided on 21 Nov to drop the groceries role. In grocery sync
-- v2 people add items in Reminders, so the role has no job in Beryl. A
-- member is now admin or editor.
--
-- Devices lose their role (20261121180000_device_roles) and get a
-- purpose instead, picked when the device is added and never changed:
--
-- - sync: grocery sync only. grocery_sync_device() accepts only these.
-- - capture: Send to Beryl only. capture_device() accepts only these.
--
-- Either kind works only while the member who issued it is a member now
-- (the rule of #268, kept). Until now a grocery sync device kept working
-- after its issuer was removed; now it gets the same 28000 as an unknown
-- token.
--
-- Owner decision (21 Nov): admins and editors may add devices. An editor
-- sees, renames, and revokes only the devices that editor added. An admin
-- sees, renames, and revokes every device.
--
-- Data move, for a database that has old rows (production has none):
--
-- - A groceries member is removed, not promoted. An admin can add the
--   person again as an editor.
-- - A device with role groceries gets purpose sync. A device with role
--   editor gets purpose capture.
--
-- Postgres cannot remove an enum value, so this migration builds a new
-- member_role type. Everything that depends on the old type is dropped
-- first and recreated afterwards from its latest definition: 48 policies
-- that compare current_member_role() with a role, the three
-- grocery_devices policies (replaced), current_member_role(),
-- add_member_by_email(), and the members_keep_last_admin trigger (its
-- column list names members.role). Each recreated function gets the same
-- signature, security mode, search_path, comment, and grants as before.
--
-- grocery_last_sync(), grocery_sync_device(), and capture_device() are
-- replaced in place (create or replace keeps their grants; the grants are
-- stated again below anyway). No grant to service_role changes: it keeps
-- execute on the six Edge Function RPCs only.

-- ---------------------------------------------------------------------
-- 1. Data move: groceries members
-- ---------------------------------------------------------------------

delete from public.members where role = 'groceries';

-- ---------------------------------------------------------------------
-- 2. Device purpose
-- ---------------------------------------------------------------------

create type public.device_purpose as enum ('sync', 'capture');
comment on type public.device_purpose is
  'What a device token may do: sync (the grocery-sync Edge Function only) or capture (the capture Edge Function, Send to Beryl, only).';

alter table public.grocery_devices add column purpose public.device_purpose;

update public.grocery_devices
set purpose = case when role = 'groceries' then 'sync' else 'capture' end::public.device_purpose;

alter table public.grocery_devices alter column purpose set not null;

comment on column public.grocery_devices.purpose is
  'What the device may do: sync (grocery sync only) or capture (Send to Beryl only). Picked when the device is added. It cannot be changed: revoke the device and add a new one.';
comment on column public.grocery_devices.created_by is
  'Member who issued the device. Null when the user is deleted. An editor sees and revokes only the devices with their own id here.';

-- The role, its cap, and the effective role go.
drop trigger grocery_devices_cap_role on public.grocery_devices;
drop function public.grocery_devices_cap_role();

-- ---------------------------------------------------------------------
-- 3. Token checks
-- ---------------------------------------------------------------------

-- Same signature, errors, and grants as in 20261115140000_grocery_sync.
-- Only a sync device whose issuer is a member now is found: a capture
-- token, or a token whose issuer was removed, gets the same 28000 as an
-- unknown token, so grocery-sync answers 401.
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
    and d.revoked_at is null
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
  'Internal. Returns the id of the active sync device with this token hash and locks its row. Raises SQLSTATE 28000 when the hash is malformed, unknown, or revoked, when the device is not a sync device, or when the member who issued it is not a member now.';

revoke execute on function public.grocery_sync_device(text)
  from public, anon, authenticated, service_role;

-- Same signature and errors as in 20261121180000_device_roles. It no
-- longer calls grocery_sync_device(), which now finds sync devices only.
-- A malformed, unknown, or revoked token raises 28000 (401). A sync
-- device, or a device whose issuer is not a member now, raises BR403.
create or replace function public.capture_device(device_token_hash text)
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

  if found_purpose <> 'capture'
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
comment on function public.capture_device(text) is
  'Internal. Returns the id of the active device with this token hash, and locks its row. Raises SQLSTATE 28000 when the hash is malformed, unknown, or revoked, and BR403 when the device is not a capture device or the member who issued it is not a member now.';

revoke execute on function public.capture_device(text)
  from public, anon, authenticated, service_role;

drop function public.grocery_device_effective_role(uuid);

alter table public.grocery_devices
  drop constraint grocery_devices_role_not_admin,
  drop column role;

-- ---------------------------------------------------------------------
-- 4. Drop what depends on the old member_role
-- ---------------------------------------------------------------------

drop policy grocery_devices_select_admin on public.grocery_devices;
drop policy grocery_devices_insert_admin on public.grocery_devices;
drop policy grocery_devices_update_admin on public.grocery_devices;
drop policy canonical_ingredients_delete_admin_editor on public.canonical_ingredients;
drop policy canonical_ingredients_insert_admin_editor on public.canonical_ingredients;
drop policy canonical_ingredients_select_admin_editor on public.canonical_ingredients;
drop policy canonical_ingredients_update_admin_editor on public.canonical_ingredients;
drop policy ingredient_aliases_delete_admin_editor on public.ingredient_aliases;
drop policy ingredient_aliases_insert_admin_editor on public.ingredient_aliases;
drop policy ingredient_aliases_select_admin_editor on public.ingredient_aliases;
drop policy ingredient_aliases_update_admin_editor on public.ingredient_aliases;
drop policy recipes_delete_admin_editor on public.recipes;
drop policy recipes_insert_admin_editor on public.recipes;
drop policy recipes_select_admin_editor on public.recipes;
drop policy recipes_update_admin_editor on public.recipes;
drop policy recipe_ingredients_delete_admin_editor on public.recipe_ingredients;
drop policy recipe_ingredients_insert_admin_editor on public.recipe_ingredients;
drop policy recipe_ingredients_select_admin_editor on public.recipe_ingredients;
drop policy recipe_ingredients_update_admin_editor on public.recipe_ingredients;
drop policy members_delete_admin on public.members;
drop policy members_insert_admin on public.members;
drop policy members_select_own_or_admin on public.members;
drop policy members_update_admin on public.members;
drop policy household_settings_select_admin_editor on public.household_settings;
drop policy household_settings_update_admin_editor on public.household_settings;
drop policy preferences_delete_admin_editor on public.preferences;
drop policy preferences_insert_admin_editor on public.preferences;
drop policy preferences_select_admin_editor on public.preferences;
drop policy preferences_update_admin_editor on public.preferences;
drop policy preference_notes_delete_admin_editor on public.preference_notes;
drop policy preference_notes_insert_admin_editor on public.preference_notes;
drop policy preference_notes_select_admin_editor on public.preference_notes;
drop policy preference_notes_update_admin_editor on public.preference_notes;
drop policy attention_items_delete_admin_editor on public.attention_items;
drop policy attention_items_insert_admin_editor on public.attention_items;
drop policy attention_items_select_admin_editor on public.attention_items;
drop policy attention_items_update_admin_editor on public.attention_items;
drop policy parse_corrections_insert_admin_editor on public.parse_corrections;
drop policy parse_corrections_select_admin_editor on public.parse_corrections;
drop policy grocery_list_items_select_members on public.grocery_list_items;
drop policy grocery_queue_delete_pending on public.grocery_queue;
drop policy grocery_queue_insert_members on public.grocery_queue;
drop policy grocery_queue_select_members on public.grocery_queue;
drop policy grocery_purchases_select_members on public.grocery_purchases;
drop policy plan_entries_delete_admin_editor on public.plan_entries;
drop policy plan_entries_insert_admin_editor on public.plan_entries;
drop policy plan_entries_select_admin_editor on public.plan_entries;
drop policy plan_entries_update_admin_editor on public.plan_entries;
drop policy cooked_meals_delete_admin_editor on public.cooked_meals;
drop policy cooked_meals_insert_admin_editor on public.cooked_meals;
drop policy cooked_meals_select_admin_editor on public.cooked_meals;

drop trigger members_keep_last_admin on public.members;
drop function public.add_member_by_email(text, public.member_role, text);
drop function public.current_member_role();

-- ---------------------------------------------------------------------
-- 5. The new member_role
-- ---------------------------------------------------------------------

alter type public.member_role rename to member_role_old;

create type public.member_role as enum ('admin', 'editor');
comment on type public.member_role is
  'What a household member may do: admin (everything, including members) or editor (recipes, plans, groceries, and their own devices).';

alter table public.members
  alter column role type public.member_role using role::text::public.member_role;

drop type public.member_role_old;

-- ---------------------------------------------------------------------
-- 6. Recreate the functions and the trigger
-- ---------------------------------------------------------------------

-- As in 20261114200148_member_roles_rls.
create function public.current_member_role()
returns public.member_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.members as m
  where m.user_id = (select auth.uid());
$$;
comment on function public.current_member_role() is
  'The calling user''s member role, or null when the caller is not a member or not signed in.';

revoke execute on function public.current_member_role() from public, anon, service_role;
grant execute on function public.current_member_role() to authenticated;

-- members_keep_last_admin() itself is unchanged; only its trigger, which
-- names members.role in its column list, had to go for the type change.
create trigger members_keep_last_admin
  before update of role or delete on public.members
  for each row execute function public.members_keep_last_admin();

-- As in 20261115040000_add_member_by_email.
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

-- As in 20261115140000_grocery_sync, without groceries. The device times
-- are shown on the Groceries page to every member.
create or replace function public.grocery_last_sync()
returns table (last_pull_at timestamptz, last_push_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select max(d.last_pull_at), max(d.last_push_at)
  from public.grocery_devices as d
  where (select public.current_member_role()) in ('admin', 'editor');
$$;
comment on function public.grocery_last_sync() is
  'The latest pull and push times across all devices. Nulls when no device has synced, or when the caller is not a member.';

revoke execute on function public.grocery_last_sync() from public, anon, service_role;
grant execute on function public.grocery_last_sync() to authenticated;

-- ---------------------------------------------------------------------
-- 7. Recreate the policies, without groceries
-- ---------------------------------------------------------------------

-- `(select ...)` makes Postgres evaluate the function once per statement.
-- Each policy is as before, except that groceries is gone from every list.

-- canonical_ingredients
create policy canonical_ingredients_delete_admin_editor on public.canonical_ingredients
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy canonical_ingredients_insert_admin_editor on public.canonical_ingredients
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy canonical_ingredients_select_admin_editor on public.canonical_ingredients
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy canonical_ingredients_update_admin_editor on public.canonical_ingredients
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- ingredient_aliases
create policy ingredient_aliases_delete_admin_editor on public.ingredient_aliases
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy ingredient_aliases_insert_admin_editor on public.ingredient_aliases
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy ingredient_aliases_select_admin_editor on public.ingredient_aliases
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy ingredient_aliases_update_admin_editor on public.ingredient_aliases
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- recipes
create policy recipes_delete_admin_editor on public.recipes
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipes_insert_admin_editor on public.recipes
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipes_select_admin_editor on public.recipes
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipes_update_admin_editor on public.recipes
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- recipe_ingredients
create policy recipe_ingredients_delete_admin_editor on public.recipe_ingredients
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipe_ingredients_insert_admin_editor on public.recipe_ingredients
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipe_ingredients_select_admin_editor on public.recipe_ingredients
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipe_ingredients_update_admin_editor on public.recipe_ingredients
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- members
create policy members_delete_admin on public.members
  for delete to authenticated
  using ((select public.current_member_role()) = 'admin');
create policy members_insert_admin on public.members
  for insert to authenticated
  with check ((select public.current_member_role()) = 'admin');
create policy members_select_own_or_admin on public.members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.current_member_role()) = 'admin'
  );
create policy members_update_admin on public.members
  for update to authenticated
  using ((select public.current_member_role()) = 'admin')
  with check ((select public.current_member_role()) = 'admin');

-- household_settings
create policy household_settings_select_admin_editor on public.household_settings
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy household_settings_update_admin_editor on public.household_settings
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- preferences
create policy preferences_delete_admin_editor on public.preferences
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy preferences_insert_admin_editor on public.preferences
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy preferences_select_admin_editor on public.preferences
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy preferences_update_admin_editor on public.preferences
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- preference_notes
create policy preference_notes_delete_admin_editor on public.preference_notes
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy preference_notes_insert_admin_editor on public.preference_notes
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy preference_notes_select_admin_editor on public.preference_notes
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy preference_notes_update_admin_editor on public.preference_notes
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- attention_items
create policy attention_items_delete_admin_editor on public.attention_items
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy attention_items_insert_admin_editor on public.attention_items
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy attention_items_select_admin_editor on public.attention_items
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy attention_items_update_admin_editor on public.attention_items
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- parse_corrections
create policy parse_corrections_insert_admin_editor on public.parse_corrections
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy parse_corrections_select_admin_editor on public.parse_corrections
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- grocery_list_items
create policy grocery_list_items_select_members on public.grocery_list_items
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- grocery_queue
create policy grocery_queue_delete_pending on public.grocery_queue
  for delete to authenticated
  using (
    delivered_at is null
    and (select public.current_member_role()) in ('admin', 'editor')
  );
create policy grocery_queue_insert_members on public.grocery_queue
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy grocery_queue_select_members on public.grocery_queue
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- grocery_purchases
create policy grocery_purchases_select_members on public.grocery_purchases
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- plan_entries
create policy plan_entries_delete_admin_editor on public.plan_entries
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy plan_entries_insert_admin_editor on public.plan_entries
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy plan_entries_select_admin_editor on public.plan_entries
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy plan_entries_update_admin_editor on public.plan_entries
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));

-- cooked_meals
create policy cooked_meals_delete_admin_editor on public.cooked_meals
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy cooked_meals_insert_admin_editor on public.cooked_meals
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy cooked_meals_select_admin_editor on public.cooked_meals
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- grocery_devices: admins see and change every device. An editor sees and
-- changes only the devices that editor added. Both may add a device;
-- created_by defaults to auth.uid() and the API cannot set it.
create policy grocery_devices_select_admin_or_issuer on public.grocery_devices
  for select to authenticated
  using (
    (select public.current_member_role()) = 'admin'
    or (
      (select public.current_member_role()) = 'editor'
      and created_by = (select auth.uid())
    )
  );
create policy grocery_devices_insert_admin_editor on public.grocery_devices
  for insert to authenticated
  with check (
    (select public.current_member_role()) in ('admin', 'editor')
    and created_by = (select auth.uid())
  );
create policy grocery_devices_update_admin_or_issuer on public.grocery_devices
  for update to authenticated
  using (
    (select public.current_member_role()) = 'admin'
    or (
      (select public.current_member_role()) = 'editor'
      and created_by = (select auth.uid())
    )
  )
  with check (
    (select public.current_member_role()) = 'admin'
    or (
      (select public.current_member_role()) = 'editor'
      and created_by = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------
-- 8. Table privileges
-- ---------------------------------------------------------------------

-- Dropping grocery_devices.role dropped its select and insert grants. The
-- purpose is picked on insert and shown in the list. Nobody may update
-- it. members.role keeps its column grants through the type change.
grant select (purpose), insert (purpose) on table public.grocery_devices to authenticated;
