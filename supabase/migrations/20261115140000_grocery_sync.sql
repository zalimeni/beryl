-- Grocery sync with the iCloud Reminders "Groceries" list (issue #18).
--
-- The Reminders list is the source of truth. Beryl never writes to it. An
-- iOS Shortcut on a family phone is the only bridge. It calls the
-- grocery-sync Edge Function twice per run:
--
-- 1. Pull: get the additions that Beryl queued, add them to Reminders.
-- 2. Push: send a snapshot of the whole list (open items and recently
--    completed items), and acknowledge the additions it added.
--
-- This migration adds:
--
-- - grocery_devices: one row per Shortcut device, with the SHA-256 hash of
--   its bearer token. Admins issue and revoke devices in the app.
-- - grocery_list_items: a mirror of the Reminders list, for display.
-- - grocery_queue: additions that Beryl wants on the list.
-- - grocery_purchases: one row per observed purchase (an item completed).
-- - grocery_sync_pull() and grocery_sync_push(): the work of each call, in
--   one transaction each. Only service_role (the Edge Function) can run
--   them. They take the token hash, so a call with no valid device does
--   nothing.
-- - grocery_last_sync(): the last pull and push times, for the Groceries
--   page.
--
-- Access: admins, editors, and the groceries role read the mirror, the
-- queue, and the purchases, and add to the queue. Only admins manage
-- devices. anon gets nothing. See docs/grocery-sync.md.

-- ---------------------------------------------------------------------
-- grocery_devices
-- ---------------------------------------------------------------------

create table public.grocery_devices (
  id uuid not null default gen_random_uuid(),
  name text not null,
  token_hash text not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_pull_at timestamptz,
  last_push_at timestamptz,
  revoked_at timestamptz,
  constraint grocery_devices_pkey primary key (id),
  constraint grocery_devices_token_hash_key unique (token_hash),
  constraint grocery_devices_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint grocery_devices_name_not_blank
    check (name ~ '\S'),
  constraint grocery_devices_name_length
    check (char_length(name) <= 60),
  constraint grocery_devices_token_hash_format
    check (token_hash ~ '^[0-9a-f]{64}$')
);

comment on table public.grocery_devices is
  'Devices that may call the grocery-sync Edge Function, such as a phone that runs the sync Shortcut. Only the SHA-256 hash of each device token is stored. A revoked device stays for reference and can never be used again.';
comment on column public.grocery_devices.name is
  'Name shown in the app, for example "Kitchen phone". Not blank, at most 60 characters.';
comment on column public.grocery_devices.token_hash is
  'Lowercase hex SHA-256 of the device token. The token itself is shown once when it is issued and never stored. Not readable through the API.';
comment on column public.grocery_devices.created_by is
  'Admin who issued the device. Null when the user is deleted.';
comment on column public.grocery_devices.last_used_at is
  'When the device last made a call that passed the token check. Null until then.';
comment on column public.grocery_devices.last_pull_at is
  'When the device last pulled queued additions.';
comment on column public.grocery_devices.last_push_at is
  'When the device last pushed a list snapshot.';
comment on column public.grocery_devices.revoked_at is
  'When an admin revoked the device. Null while the device is active. Once set, it cannot be cleared.';

create trigger grocery_devices_set_updated_at
  before update on public.grocery_devices
  for each row execute function public.set_updated_at();

-- A revoked token stays revoked. Issue a new device instead.
create function public.grocery_devices_keep_revoked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'a revoked device cannot be restored'
      using errcode = '42501',
            hint = 'Issue a new device instead.';
  end if;
  return new;
end;
$$;
comment on function public.grocery_devices_keep_revoked() is
  'Trigger function that blocks clearing or changing revoked_at once it is set.';

revoke execute on function public.grocery_devices_keep_revoked()
  from public, anon, authenticated, service_role;

create trigger grocery_devices_keep_revoked
  before update of revoked_at on public.grocery_devices
  for each row execute function public.grocery_devices_keep_revoked();

alter table public.grocery_devices enable row level security;

-- ---------------------------------------------------------------------
-- grocery_list_items (the mirror)
-- ---------------------------------------------------------------------

create table public.grocery_list_items (
  id uuid not null default gen_random_uuid(),
  item_key text not null,
  title text not null,
  title_norm text not null,
  notes text,
  completed boolean not null default false,
  completed_at timestamptz,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint grocery_list_items_pkey primary key (id),
  constraint grocery_list_items_item_key_key unique (item_key),
  constraint grocery_list_items_item_key_length
    check (char_length(item_key) between 3 and 260),
  constraint grocery_list_items_title_not_blank
    check (title ~ '\S'),
  constraint grocery_list_items_title_length
    check (char_length(title) <= 200),
  constraint grocery_list_items_title_norm_length
    check (char_length(title_norm) between 1 and 200),
  constraint grocery_list_items_notes_length
    check (char_length(notes) <= 500)
);

comment on table public.grocery_list_items is
  'Mirror of the Reminders grocery list as of the last snapshot: open items and recently completed items. Written only by grocery_sync_push(). Item text is untrusted input from the phone.';
comment on column public.grocery_list_items.item_key is
  'Identity of the item across snapshots: "id:" plus the Reminders identifier when the Shortcut sends one, otherwise "t:" plus the normalised title.';
comment on column public.grocery_list_items.title is
  'Title as last sent, after control characters are removed. At most 200 characters.';
comment on column public.grocery_list_items.title_norm is
  'Normalised title: cleaned, whitespace collapsed, lowercase. Used to tell a rename from a case change.';
comment on column public.grocery_list_items.notes is
  'Notes as last sent, if any. At most 500 characters.';
comment on column public.grocery_list_items.completed is
  'True when the item is completed in Reminders.';
comment on column public.grocery_list_items.completed_at is
  'Latest completion date sent for the item. Null when none was sent.';
comment on column public.grocery_list_items.first_seen_at is
  'When a snapshot first had the item.';
comment on column public.grocery_list_items.updated_at is
  'When the row last changed. A snapshot that changes nothing leaves it alone.';

create index grocery_list_items_open_idx
  on public.grocery_list_items (title_norm)
  where not completed;
create index grocery_list_items_completed_idx
  on public.grocery_list_items (completed_at desc)
  where completed;

create trigger grocery_list_items_set_updated_at
  before update on public.grocery_list_items
  for each row execute function public.set_updated_at();

alter table public.grocery_list_items enable row level security;

-- ---------------------------------------------------------------------
-- grocery_queue
-- ---------------------------------------------------------------------

create table public.grocery_queue (
  id uuid not null default gen_random_uuid(),
  title text not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  delivered_device_id uuid,
  constraint grocery_queue_pkey primary key (id),
  constraint grocery_queue_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint grocery_queue_delivered_device_id_fkey
    foreign key (delivered_device_id) references public.grocery_devices (id) on delete set null,
  constraint grocery_queue_title_not_blank
    check (title ~ '\S'),
  constraint grocery_queue_title_length
    check (char_length(title) <= 200),
  constraint grocery_queue_device_needs_delivered_at
    check (delivered_device_id is null or delivered_at is not null)
);

comment on table public.grocery_queue is
  'Additions that Beryl wants on the Reminders list. An item is pending until a device acknowledges that it added it. Delivered items stay for reference.';
comment on column public.grocery_queue.title is
  'Text of the reminder to add. Not blank, at most 200 characters.';
comment on column public.grocery_queue.created_by is
  'Member who queued the item. Defaults to the caller. Null when a server job queued it, or when the user is deleted.';
comment on column public.grocery_queue.delivered_at is
  'When a device acknowledged the item. Null while pending.';
comment on column public.grocery_queue.delivered_device_id is
  'Device that acknowledged the item. Null while pending, or when the device is deleted.';

create index grocery_queue_pending_idx
  on public.grocery_queue (created_at)
  where delivered_at is null;

alter table public.grocery_queue enable row level security;

-- ---------------------------------------------------------------------
-- grocery_purchases
-- ---------------------------------------------------------------------

create table public.grocery_purchases (
  id uuid not null default gen_random_uuid(),
  item_key text not null,
  title text not null,
  completed_at timestamptz not null,
  completed_at_source text not null,
  device_id uuid,
  recorded_at timestamptz not null default now(),
  constraint grocery_purchases_pkey primary key (id),
  constraint grocery_purchases_item_key_completed_at_key unique (item_key, completed_at),
  constraint grocery_purchases_device_id_fkey
    foreign key (device_id) references public.grocery_devices (id) on delete set null,
  constraint grocery_purchases_title_not_blank
    check (title ~ '\S'),
  constraint grocery_purchases_title_length
    check (char_length(title) <= 200),
  constraint grocery_purchases_completed_at_source_known
    check (completed_at_source in ('reminders', 'observed'))
);

comment on table public.grocery_purchases is
  'One row per purchase seen in a snapshot: an item completed since Beryl last saw it. Written only by grocery_sync_push(). A later issue maps titles to canonical ingredients.';
comment on column public.grocery_purchases.item_key is
  'Item identity, as in grocery_list_items.item_key.';
comment on column public.grocery_purchases.title is
  'Title of the item when the purchase was recorded.';
comment on column public.grocery_purchases.completed_at is
  'When the item was completed. With item_key, unique, so a repeated snapshot records nothing new.';
comment on column public.grocery_purchases.completed_at_source is
  '"reminders" when the Shortcut sent the completion date, "observed" when Beryl saw the item change from open to completed and used the sync time.';
comment on column public.grocery_purchases.device_id is
  'Device whose snapshot recorded the purchase. Null when the device is deleted.';

create index grocery_purchases_completed_at_idx
  on public.grocery_purchases (completed_at desc);

alter table public.grocery_purchases enable row level security;

-- ---------------------------------------------------------------------
-- Helper: find an active device by token hash
-- ---------------------------------------------------------------------

-- Internal. Raises the same error for a malformed hash, an unknown hash, and
-- a revoked device, so the Edge Function answers each with the same 401.
-- `for update` makes concurrent calls from one device wait for each other.
create function public.grocery_sync_device(device_token_hash text)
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
  for update;

  if found_id is null then
    raise exception 'device not recognised' using errcode = '28000';
  end if;
  return found_id;
end;
$$;
comment on function public.grocery_sync_device(text) is
  'Internal. Returns the id of the active device with this token hash and locks its row. Raises SQLSTATE 28000 when the hash is malformed, unknown, or revoked.';

revoke execute on function public.grocery_sync_device(text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- grocery_sync_pull
-- ---------------------------------------------------------------------

create function public.grocery_sync_pull(device_token_hash text, max_items integer default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.grocery_sync_device(device_token_hash);
  cap integer := least(greatest(coalesce(max_items, 100), 1), 100);
  pending jsonb;
  pending_count integer;
begin
  update public.grocery_devices
  set last_used_at = now(), last_pull_at = now()
  where id = device;

  -- One more than the cap tells whether more are waiting.
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title)
                            order by q.created_at, q.id), '[]'::jsonb),
         count(*)::integer
  into pending, pending_count
  from (
    select gq.id, gq.title, gq.created_at
    from public.grocery_queue as gq
    where gq.delivered_at is null
    order by gq.created_at, gq.id
    limit cap + 1
  ) as q;

  if pending_count > cap then
    pending := pending - cap;
  end if;

  return jsonb_build_object('items', pending, 'more', pending_count > cap);
end;
$$;
comment on function public.grocery_sync_pull(text, integer) is
  'For the grocery-sync Edge Function. Checks the device token hash, records the pull time, and returns {items: [{id, title}], more} with up to max_items (1 to 100) pending queue items, oldest first. Changes no queue item. Raises SQLSTATE 28000 for an unknown or revoked device.';

revoke execute on function public.grocery_sync_pull(text, integer)
  from public, anon, authenticated;
grant execute on function public.grocery_sync_pull(text, integer) to service_role;

-- ---------------------------------------------------------------------
-- grocery_sync_push
-- ---------------------------------------------------------------------

-- `entries` is the snapshot after the Edge Function has cleaned it: one
-- object per item key, with key, title, norm, notes, completed (the item's
-- state), and completed_at (the latest completion date sent for that key,
-- or null). The function checks the shape again, because it is the last
-- line of defence.
--
-- A purchase is recorded when:
-- - an entry has a completion date that is not yet recorded for its key, or
-- - an entry is completed with no date, and the mirror had it open.
-- So a repeated snapshot records nothing, and changes no mirror row.
create function public.grocery_sync_push(
  device_token_hash text,
  entries jsonb,
  delivered uuid[] default '{}'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.grocery_sync_device(device_token_hash);
  n_added integer;
  n_reopened integer;
  n_renamed integer;
  n_removed integer;
  n_bought integer;
  n_bought_observed integer;
  n_delivered integer;
  n_open integer;
  n_completed integer;
  bad integer;
begin
  if entries is null or jsonb_typeof(entries) <> 'array' then
    raise exception 'entries must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(entries) > 500 then
    raise exception 'too many entries' using errcode = '22023';
  end if;
  if coalesce(cardinality(delivered), 0) > 100 then
    raise exception 'too many delivered ids' using errcode = '22023';
  end if;

  -- One push at a time, whichever device sends it.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.grocery_sync_push'));

  create temporary table snap on commit drop as
  select e.key, e.title, e.norm, e.notes, coalesce(e.completed, false) as completed,
         e.completed_at
  from jsonb_to_recordset(entries)
    as e(key text, title text, norm text, notes text, completed boolean,
         completed_at timestamptz);

  select count(*) into bad
  from pg_temp.snap as s
  where s.key is null or char_length(s.key) not between 3 and 260
     or s.key !~ '^(id|t):'
     or s.title is null or s.title !~ '\S' or char_length(s.title) > 200
     or s.norm is null or char_length(s.norm) not between 1 and 200
     or char_length(s.notes) > 500;
  if bad > 0 then
    raise exception 'entries hold % invalid items', bad using errcode = '22023';
  end if;
  if (select count(distinct s.key) from pg_temp.snap as s) <> (select count(*) from pg_temp.snap) then
    raise exception 'entries hold a repeated key' using errcode = '22023';
  end if;

  -- Count against the mirror as it was before this snapshot.
  select
    count(*) filter (where m.id is null and not s.completed),
    count(*) filter (where m.completed and not s.completed),
    count(*) filter (where m.id is not null and m.title_norm <> s.norm)
  into n_added, n_reopened, n_renamed
  from pg_temp.snap as s
  left join public.grocery_list_items as m on m.item_key = s.key;

  -- Purchases with a completion date from Reminders.
  with ins as (
    insert into public.grocery_purchases
      (item_key, title, completed_at, completed_at_source, device_id)
    select s.key, s.title, s.completed_at, 'reminders', device
    from pg_temp.snap as s
    where s.completed_at is not null
    on conflict on constraint grocery_purchases_item_key_completed_at_key do nothing
    returning 1
  )
  select count(*) into n_bought from ins;

  -- Purchases seen as a change from open to completed, with no date.
  with ins as (
    insert into public.grocery_purchases
      (item_key, title, completed_at, completed_at_source, device_id)
    select s.key, s.title, now(), 'observed', device
    from pg_temp.snap as s
    join public.grocery_list_items as m on m.item_key = s.key
    where s.completed and s.completed_at is null and not m.completed
    on conflict on constraint grocery_purchases_item_key_completed_at_key do nothing
    returning 1
  )
  select count(*) into n_bought_observed from ins;

  -- Bring the mirror in line with the snapshot. Touch only rows that differ.
  delete from public.grocery_list_items as m
  where not exists (select 1 from pg_temp.snap as s where s.key = m.item_key);
  get diagnostics n_removed = row_count;

  update public.grocery_list_items as m
  set title = s.title,
      title_norm = s.norm,
      notes = s.notes,
      completed = s.completed,
      completed_at = s.completed_at
  from pg_temp.snap as s
  where s.key = m.item_key
    and (m.title, m.title_norm, m.notes, m.completed, m.completed_at)
        is distinct from (s.title, s.norm, s.notes, s.completed, s.completed_at);

  insert into public.grocery_list_items
    (item_key, title, title_norm, notes, completed, completed_at)
  select s.key, s.title, s.norm, s.notes, s.completed, s.completed_at
  from pg_temp.snap as s
  where not exists (select 1 from public.grocery_list_items as m where m.item_key = s.key);

  -- Acknowledge delivered queue items. An id that is unknown or already
  -- delivered is ignored, so a retried push is harmless.
  update public.grocery_queue as q
  set delivered_at = now(), delivered_device_id = device
  where q.id = any(coalesce(delivered, '{}'))
    and q.delivered_at is null;
  get diagnostics n_delivered = row_count;

  select count(*) filter (where not s.completed), count(*) filter (where s.completed)
  into n_open, n_completed
  from pg_temp.snap as s;

  update public.grocery_devices
  set last_used_at = now(), last_push_at = now()
  where id = device;

  drop table pg_temp.snap;

  return jsonb_build_object(
    'added', n_added,
    'reopened', n_reopened,
    'renamed', n_renamed,
    'removed', n_removed,
    'bought', n_bought + n_bought_observed,
    'delivered', n_delivered,
    'open', n_open,
    'completed', n_completed
  );
end;
$$;
comment on function public.grocery_sync_push(text, jsonb, uuid[]) is
  'For the grocery-sync Edge Function. Checks the device token hash, diffs the cleaned snapshot against the mirror, records purchases, replaces the mirror with the snapshot (touching only changed rows), marks the delivered queue items, and returns counts: added, reopened, renamed, removed, bought, delivered, open, completed. Raises SQLSTATE 28000 for an unknown or revoked device and 22023 for a malformed snapshot.';

revoke execute on function public.grocery_sync_push(text, jsonb, uuid[])
  from public, anon, authenticated;
grant execute on function public.grocery_sync_push(text, jsonb, uuid[]) to service_role;

-- ---------------------------------------------------------------------
-- grocery_last_sync
-- ---------------------------------------------------------------------

-- The Groceries page shows when the list last synced. Device rows are for
-- admins only, so this returns the two times and nothing else, and only to
-- a member who may see the grocery list.
create function public.grocery_last_sync()
returns table (last_pull_at timestamptz, last_push_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select max(d.last_pull_at), max(d.last_push_at)
  from public.grocery_devices as d
  where (select public.current_member_role()) in ('admin', 'editor', 'groceries');
$$;
comment on function public.grocery_last_sync() is
  'The latest pull and push times across all devices. Nulls when no device has synced, or when the caller may not see the grocery list.';

revoke execute on function public.grocery_last_sync() from public, anon, service_role;
grant execute on function public.grocery_last_sync() to authenticated;

-- ---------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------

-- Explicit grants, as in earlier migrations. anon gets nothing. service_role
-- gets no table rights either: the Edge Function works only through the
-- two sync functions, which run as their owner.
revoke all on table
  public.grocery_devices,
  public.grocery_list_items,
  public.grocery_queue,
  public.grocery_purchases
from anon, authenticated, service_role;

-- Devices: admins see everything but the token hash. They insert a name and
-- a hash (the app makes the token and shows it once), rename, and revoke.
grant select (id, name, created_by, created_at, updated_at, last_used_at, last_pull_at,
              last_push_at, revoked_at)
  on table public.grocery_devices to authenticated;
grant insert (name, token_hash) on table public.grocery_devices to authenticated;
grant update (name, revoked_at) on table public.grocery_devices to authenticated;

-- The mirror and the purchases are read-only through the API.
grant select on table public.grocery_list_items, public.grocery_purchases to authenticated;

-- The queue: members add a title, and may remove a pending item.
grant select, delete on table public.grocery_queue to authenticated;
grant insert (title) on table public.grocery_queue to authenticated;

-- ---------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------

-- `(select ...)` makes Postgres evaluate the function once per statement.

create policy grocery_devices_select_admin on public.grocery_devices
  for select to authenticated
  using ((select public.current_member_role()) = 'admin');
create policy grocery_devices_insert_admin on public.grocery_devices
  for insert to authenticated
  with check ((select public.current_member_role()) = 'admin');
create policy grocery_devices_update_admin on public.grocery_devices
  for update to authenticated
  using ((select public.current_member_role()) = 'admin')
  with check ((select public.current_member_role()) = 'admin');

create policy grocery_list_items_select_members on public.grocery_list_items
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor', 'groceries'));

create policy grocery_purchases_select_members on public.grocery_purchases
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor', 'groceries'));

create policy grocery_queue_select_members on public.grocery_queue
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor', 'groceries'));
create policy grocery_queue_insert_members on public.grocery_queue
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor', 'groceries'));
create policy grocery_queue_delete_pending on public.grocery_queue
  for delete to authenticated
  using (
    delivered_at is null
    and (select public.current_member_role()) in ('admin', 'editor', 'groceries')
  );
