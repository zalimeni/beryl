-- Grocery sync v2 tables (issue #295, part of #291).
--
-- Each Beryl line now has a state (waiting, claimed by a phone, on the
-- list, bought, removed), links to the recipes it serves, and at most one
-- purchase. A device stores the Reminders list name it expects and the one
-- it last reported. See docs/grocery-sync.md, "What Beryl stores (v2)".
--
-- This migration writes no functions. #296, #126, and #125 add them.
-- grocery_sync_pull(), grocery_sync_push(), and grocery_list_items stay as
-- they are; #300 removes them.
--
-- Access changes:
--
-- - grocery_queue: nobody inserts through the API any more (the only
--   writer will be grocery_queue_send, #296). Members may still read it
--   and delete a pending line. The new columns are readable through the
--   existing table-level select grant; no insert or update grant covers
--   them.
-- - grocery_queue_recipes: new, read-only for members (admin and editor).
-- - grocery_devices: the three new list-name columns are readable by those
--   who may read the device. Only list_name may be updated.
-- - grocery_purchases: the new columns are readable through the existing
--   table-level select grant.
-- - anon and service_role get nothing on any new object.

-- ---------------------------------------------------------------------
-- 1. State of a line
-- ---------------------------------------------------------------------

create type public.grocery_line_status as enum
  ('pending', 'claimed', 'on_list', 'bought', 'removed');

comment on type public.grocery_line_status is
  'Where a Beryl grocery line is: pending (waiting for a phone), claimed (a phone took it and has not confirmed), on_list (in Reminders), bought (completed in Reminders), removed (gone from Reminders without being completed).';

-- ---------------------------------------------------------------------
-- 2. grocery_queue
-- ---------------------------------------------------------------------

alter table public.grocery_queue
  add column status public.grocery_line_status not null default 'pending',
  add column status_at timestamptz not null default now(),
  add column canonical_ingredient_id uuid,
  add column item_norm text,
  add column buy_as public.grocery_buy_as,
  add column amount_text text,
  add column amounts jsonb not null default '[]',
  add column url_path text,
  add column claimed_device_id uuid,
  add column claimed_at timestamptz,
  add column list_name text,
  add column last_seen_at timestamptz,
  add column last_seen_title text,
  add column reminder_id text;

alter table public.grocery_queue
  add constraint grocery_queue_canonical_ingredient_id_fkey
    foreign key (canonical_ingredient_id)
    references public.canonical_ingredients (id) on delete set null,
  add constraint grocery_queue_claimed_device_id_fkey
    foreign key (claimed_device_id)
    references public.grocery_devices (id) on delete set null,
  add constraint grocery_queue_amount_text_length
    check (char_length(amount_text) <= 200),
  add constraint grocery_queue_amounts_is_array
    check (jsonb_typeof(amounts) = 'array'),
  add constraint grocery_queue_url_path_length
    check (char_length(url_path) <= 300),
  add constraint grocery_queue_list_name_length
    check (char_length(list_name) <= 100),
  add constraint grocery_queue_last_seen_title_length
    check (char_length(last_seen_title) <= 200),
  add constraint grocery_queue_reminder_id_length
    check (char_length(reminder_id) <= 200),
  add constraint grocery_queue_claimed_needs_time
    check (status <> 'claimed' or claimed_at is not null);

comment on column public.grocery_queue.status is
  'Where the line is: pending, claimed, on_list, bought, or removed. Changed only by the sync functions.';
comment on column public.grocery_queue.status_at is
  'When status last changed.';
comment on column public.grocery_queue.canonical_ingredient_id is
  'Catalog ingredient the line is for. Null when the line has none, or when the catalog row is deleted.';
comment on column public.grocery_queue.item_norm is
  'Normalised ingredient name, used to tell lines for the same ingredient apart when there is no catalog row.';
comment on column public.grocery_queue.buy_as is
  'How the line is bought: pantry, whole, or measured. Null when the line was sent without a kind.';
comment on column public.grocery_queue.amount_text is
  'Amount as shown on the reminder, for example "400 g". At most 200 characters. Null for a line with no amount. The title stays the ingredient name alone.';
comment on column public.grocery_queue.amounts is
  'The amounts behind amount_text, as a JSON array of {quantity, unit} objects. Empty when there is none.';
comment on column public.grocery_queue.url_path is
  'Path of the Beryl page the reminder links to, without the host. At most 300 characters.';
comment on column public.grocery_queue.claimed_device_id is
  'Device that claimed the line. Null while pending, or when the device is deleted.';
comment on column public.grocery_queue.claimed_at is
  'When the line was claimed. Required while status is claimed.';
comment on column public.grocery_queue.list_name is
  'Name of the Reminders list the line was last seen on. At most 100 characters.';
comment on column public.grocery_queue.last_seen_at is
  'When a snapshot last had the line.';
comment on column public.grocery_queue.last_seen_title is
  'Title of the reminder as the phone last sent it. At most 200 characters.';
comment on column public.grocery_queue.reminder_id is
  'Reminders identifier of the line, as the phone last sent it. At most 200 characters.';

comment on constraint grocery_queue_claimed_needs_time on public.grocery_queue is
  'A claimed line has the time of the claim. The device is not required: claimed_device_id is cleared when the device is deleted, and a claimed line with no device is free for any device to claim.';

-- Lines a phone has yet to take, oldest first.
create index grocery_queue_waiting_idx
  on public.grocery_queue (status, created_at)
  where status in ('pending', 'claimed');

-- Lines still open (not bought or removed) for an ingredient, for merging
-- and for the "already on the list" check.
create index grocery_queue_open_ingredient_idx
  on public.grocery_queue (canonical_ingredient_id)
  where status in ('pending', 'claimed', 'on_list');

-- ---------------------------------------------------------------------
-- 3. grocery_queue_recipes
-- ---------------------------------------------------------------------

create table public.grocery_queue_recipes (
  queue_id uuid not null,
  recipe_id uuid not null,
  constraint grocery_queue_recipes_pkey primary key (queue_id, recipe_id),
  constraint grocery_queue_recipes_queue_id_fkey
    foreign key (queue_id) references public.grocery_queue (id) on delete cascade,
  constraint grocery_queue_recipes_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete cascade
);

comment on table public.grocery_queue_recipes is
  'Links a Beryl grocery line to the recipes it serves. Written only by grocery_queue_send() (#296). A link goes when the line or the recipe is deleted.';
comment on column public.grocery_queue_recipes.queue_id is
  'The grocery line.';
comment on column public.grocery_queue_recipes.recipe_id is
  'A recipe the line serves.';

create index grocery_queue_recipes_recipe_id_idx
  on public.grocery_queue_recipes (recipe_id);

alter table public.grocery_queue_recipes enable row level security;

-- ---------------------------------------------------------------------
-- 4. grocery_devices
-- ---------------------------------------------------------------------

alter table public.grocery_devices
  add column list_name text,
  add column reported_list_name text,
  add column reported_list_name_at timestamptz;

alter table public.grocery_devices
  add constraint grocery_devices_list_name_valid
    check (list_name ~ '\S' and char_length(list_name) <= 100),
  add constraint grocery_devices_reported_list_name_valid
    check (reported_list_name ~ '\S' and char_length(reported_list_name) <= 100);

comment on column public.grocery_devices.list_name is
  'Name of the Reminders list Beryl expects this device to sync. Null until set. Not blank, at most 100 characters. An admin, or the editor who added the device, can change it.';
comment on column public.grocery_devices.reported_list_name is
  'Name of the Reminders list the device last reported. Written only by the sync functions. Not blank, at most 100 characters.';
comment on column public.grocery_devices.reported_list_name_at is
  'When the device last reported a list name.';

-- ---------------------------------------------------------------------
-- 5. grocery_purchases
-- ---------------------------------------------------------------------

alter table public.grocery_purchases
  add column queue_id uuid,
  add column canonical_ingredient_id uuid;

alter table public.grocery_purchases
  add constraint grocery_purchases_queue_id_fkey
    foreign key (queue_id) references public.grocery_queue (id) on delete set null,
  add constraint grocery_purchases_canonical_ingredient_id_fkey
    foreign key (canonical_ingredient_id)
    references public.canonical_ingredients (id) on delete set null;

create unique index grocery_purchases_queue_id_key
  on public.grocery_purchases (queue_id)
  where queue_id is not null;

comment on column public.grocery_purchases.queue_id is
  'Beryl line this purchase closes. At most one purchase per line. Null for a purchase of a hand-added item, or when the line is deleted.';
comment on column public.grocery_purchases.canonical_ingredient_id is
  'Catalog ingredient that was bought. Null when unknown, or when the catalog row is deleted.';

-- ---------------------------------------------------------------------
-- 6. Grants and policies
-- ---------------------------------------------------------------------

-- Devices: the list-name columns are readable by whoever may read the
-- device (the policies are unchanged). Only list_name can be updated.
grant select (list_name, reported_list_name, reported_list_name_at)
  on table public.grocery_devices to authenticated;
grant update (list_name) on table public.grocery_devices to authenticated;

-- The new queue columns ride on the table-level select grant. No insert or
-- update grant covers them. People no longer type items, so the only
-- writer is grocery_queue_send() (#296): remove the insert grant and the
-- insert policy. Select and delete stay.
revoke insert on table public.grocery_queue from authenticated;
drop policy grocery_queue_insert_members on public.grocery_queue;

-- Only a line that no phone has taken can be deleted.
drop policy grocery_queue_delete_pending on public.grocery_queue;
create policy grocery_queue_delete_pending on public.grocery_queue
  for delete to authenticated
  using (
    status = 'pending'
    and (select public.current_member_role()) in ('admin', 'editor')
  );

-- Recipe links: read-only for every member.
revoke all on table public.grocery_queue_recipes from anon, authenticated, service_role;
grant select on table public.grocery_queue_recipes to authenticated;

create policy grocery_queue_recipes_select_members on public.grocery_queue_recipes
  for select to authenticated
  using ((select public.current_member_role()) is not null);
