-- Refresh the comments that still say "revoked" (devices are deleted now,
-- see 20261126120000_delete_revoked_devices.sql), and the created_by comment,
-- which said "Admin" but editors issue devices too. Comments only.

comment on function public.grocery_sync_pull_v2(text, integer) is
  'For the grocery-sync Edge Function. Checks the device token hash (sync devices only), records the pull time, claims up to p_max_items (1 to 100) lines for the device, and returns {items: [{id, title, notes, urlPath}], more}. Lines: pending, claimed by this device, claimed by a deleted device, or claimed more than 10 minutes ago, oldest first. Raises SQLSTATE 28000 for an unknown, deleted, or non-sync device.';

comment on function public.grocery_sync_push_v2(text, text, jsonb, jsonb) is
  'For the grocery-sync Edge Function. Checks the device token hash (sync devices only), applies the v2 line state rules to the pushed items and delivered ids (a null items list means acknowledge only: delivered ids alone, no sightings, purchases, or removals), records at most one purchase per line, stores the reported list name on the device, and returns {list, listChanged, seen, delivered, bought, removed, unknown, open}. Raises SQLSTATE 28000 for an unknown, deleted, or non-sync device and 22023 for bad input.';

comment on column public.grocery_devices.created_by is
  'Member who issued the device. Editors issue devices too. Null when the user is deleted. An editor sees and deletes only the devices with their own id here.';
