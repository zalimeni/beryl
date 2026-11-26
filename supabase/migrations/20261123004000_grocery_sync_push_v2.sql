-- Grocery sync v2 push (issue #125, part of #291).
--
-- grocery_sync_push_v2() takes what a phone saw of Beryl's own lines in
-- its Reminders list, moves each line to its new state, and records one
-- purchase per bought line. See docs/grocery-sync.md, "Push request",
-- "Line states", and "Push response".
--
-- Input, after the Edge Function (#127) has cleaned it and dropped
-- unmarked items:
--
-- - p_list: the name of the device's Reminders list, 1 to 100 characters.
-- - p_items: null, or a JSON array of at most 500 objects
--     { "line": text, "title": text, "completed"?: boolean | null,
--       "completedAt"?: ISO 8601 text with a zone | null }
--   "line" is the line id from the reminder URL. A line that is not a
--   uuid, or that does not exist, counts as unknown. "title" is stored cut
--   to 200 characters; a longer title is not refused, because matching is
--   by line id. A blank title is not refused either: it counts as no title,
--   and last_seen_title keeps its value. A missing "completed" counts as completed only when
--   "completedAt" is set. Two items for one line merge: open when any copy
--   is open, with the latest completion date.
--   Null means acknowledge only (see below).
-- - p_delivered: null or a JSON array of at most 100 line ids (text): the
--   lines from the pull that the Shortcut added. An id that is not a uuid,
--   or that does not exist, is ignored.
--
-- Acknowledge only: p_items null. The phone sends no snapshot of its list,
-- only the lines it added. The function then processes p_delivered alone,
-- by the rule below (pending or claimed, on any device, becomes on_list
-- with list_name = p_list; other states do not change). It records no
-- sighting, moves no last_seen_at or last_seen_title, marks nothing
-- bought, writes no purchase, and removes nothing: the removal rule, the
-- release of lines claimed by this device, and the unknown count are all
-- off. p_list is still required. A null or empty p_delivered changes no
-- line. The output has the same keys, with seen, bought, removed, and
-- unknown at 0; delivered counts the lines that moved, and open counts
-- the on_list lines last seen on p_list. The device times move as usual.
-- An empty p_items list is not acknowledge only: it is a snapshot of an
-- empty list.
--
-- State rules, for each line, from the state before this push:
--
-- - In p_items, open: on_list (from any state).
-- - In p_items, completed: bought (from any state), and one purchase row.
--   A line has at most one purchase, ever: a second completion, from any
--   device, records nothing.
-- - Only in p_delivered: on_list when pending or claimed, whichever device
--   holds the claim. Otherwise unchanged.
-- - In neither, on_list, and last seen on p_list: removed. A line last
--   seen on another list is never touched.
-- - In neither, and claimed by this device: back to pending, with no
--   device and no claim time. The phone pulled the line but did not add
--   it, so another phone may take it.
-- - Anything else: unchanged.
--
-- status_at moves only when the status changes. A line in p_items gets
-- list_name, last_seen_at, and last_seen_title. A line that moves to
-- on_list through p_delivered gets list_name. claimed_device_id and
-- claimed_at stay as they are, except for the release to pending.
-- delivered_at and delivered_device_id are not written (#300 drops them).
-- reminder_id is not written either.
--
-- A repeated push changes no line state and no purchase. Only the times of
-- the sighting move: last_seen_at of each line in p_items, and the
-- device's last_used_at, last_push_at, and reported_list_name_at.
--
-- Output: { list, listChanged, seen, delivered, bought, removed, unknown,
-- open }. The Edge Function adds version, ok, summary, ignored, and
-- skipped.
--
-- grocery_sync_push() (v1) and grocery_sync_pull() are unchanged; #300
-- removes them.

create function public.grocery_sync_push_v2(
  p_token_hash text,
  p_list text,
  p_items jsonb,
  p_delivered jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.grocery_sync_device(p_token_hash);
  c_uuid constant text :=
    '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  -- ISO 8601 date and time with a zone, as Shortcuts formats it.
  c_iso constant text :=
    '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,9})?)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)$';
  c_max_items constant integer := 500;
  c_max_delivered constant integer := 100;
  c_title_limit constant integer := 200;
  v_ack constant boolean := p_items is null;
  v_item jsonb;
  v_n integer;
  v_line text;
  v_done_at timestamptz;
  v_keys text[] := '{}';
  v_ids uuid[] := '{}';
  v_titles text[] := '{}';
  v_done boolean[] := '{}';
  v_done_ats timestamptz[] := '{}';
  v_delivered uuid[] := '{}';
  v_locked uuid[];
  v_list text;
  n_items integer;
  n_seen integer;
  n_delivered integer;
  n_bought integer;
  n_removed integer;
  n_open integer;
begin
  if device is null then
    raise exception 'device not recognised' using errcode = '28000';
  end if;

  -- -------------------------------------------------------------------
  -- Check the input. A bad value anywhere raises 22023 and writes nothing.
  -- -------------------------------------------------------------------

  if p_list is null or p_list !~ '\S' or pg_catalog.char_length(p_list) > 100 then
    raise exception 'The list name must be text of 1 to 100 characters.'
      using errcode = '22023';
  end if;

  if not v_ack and pg_catalog.jsonb_typeof(p_items) <> 'array' then
    raise exception 'Send the items as a list.' using errcode = '22023';
  end if;
  if not v_ack and pg_catalog.jsonb_array_length(p_items) > c_max_items then
    raise exception 'Send at most % items at a time.', c_max_items using errcode = '22023';
  end if;

  if p_delivered is not null and pg_catalog.jsonb_typeof(p_delivered) <> 'array' then
    raise exception 'Send the delivered lines as a list of line ids.' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(coalesce(p_delivered, '[]'::jsonb)) > c_max_delivered then
    raise exception 'Send at most % delivered line ids at a time.', c_max_delivered
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(coalesce(p_delivered, '[]'::jsonb)) as e(value)
    where pg_catalog.jsonb_typeof(e.value) <> 'string'
  ) then
    raise exception 'Each delivered line id must be text.' using errcode = '22023';
  end if;
  -- Ids that are not uuids, or not found, are ignored.
  v_delivered := array(
    select distinct (e.value #>> '{}')::uuid
    from pg_catalog.jsonb_array_elements(coalesce(p_delivered, '[]'::jsonb)) as e(value)
    where (e.value #>> '{}') ~ c_uuid
  );

  for v_item, v_n in
    select e.value, e.ordinality::integer
    from pg_catalog.jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as e(value, ordinality)
    order by e.ordinality
  loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object' then
      raise exception 'Item %: it must be an object.', v_n using errcode = '22023';
    end if;

    if pg_catalog.jsonb_typeof(v_item -> 'line') is distinct from 'string' then
      raise exception 'Item %: the line id must be text.', v_n using errcode = '22023';
    end if;
    v_line := v_item ->> 'line';

    if pg_catalog.jsonb_typeof(v_item -> 'title') is distinct from 'string' then
      raise exception 'Item %: the title must be text.', v_n using errcode = '22023';
    end if;

    if coalesce(pg_catalog.jsonb_typeof(v_item -> 'completed'), 'null')
       not in ('null', 'boolean') then
      raise exception 'Item %: completed must be true, false, or null.', v_n
        using errcode = '22023';
    end if;

    if coalesce(pg_catalog.jsonb_typeof(v_item -> 'completedAt'), 'null')
       not in ('null', 'string') then
      raise exception 'Item %: completedAt must be text or null.', v_n using errcode = '22023';
    end if;
    v_done_at := null;
    if v_item ->> 'completedAt' is not null then
      if v_item ->> 'completedAt' !~ c_iso then
        raise exception 'Item %: completedAt must be an ISO 8601 date and time with a zone.', v_n
          using errcode = '22023';
      end if;
      begin
        v_done_at := (v_item ->> 'completedAt')::timestamptz;
      exception
        when invalid_datetime_format
          or datetime_field_overflow
          or invalid_time_zone_displacement_value then
          raise exception 'Item %: completedAt is not a real date and time.', v_n
            using errcode = '22023';
      end;
    end if;

    -- One key per line: the uuid in its usual form, or the text as sent.
    v_keys := v_keys || case when v_line ~ c_uuid then v_line::uuid::text else v_line end;
    v_ids := v_ids || case when v_line ~ c_uuid then v_line::uuid end;
    -- A blank title counts as no title: last_seen_title is not overwritten.
    v_titles := v_titles || case
      when v_item ->> 'title' ~ '\S' then pg_catalog.left(v_item ->> 'title', c_title_limit)
    end;
    v_done := v_done || case
      when pg_catalog.jsonb_typeof(v_item -> 'completed') = 'boolean'
        then (v_item ->> 'completed')::boolean
      else v_done_at is not null
    end;
    v_done_ats := v_done_ats || v_done_at;
  end loop;

  -- -------------------------------------------------------------------
  -- Locks
  -- -------------------------------------------------------------------
  --
  -- 1. The device row, in grocery_sync_device() above, before anything
  --    else. A pull and a push from one device wait for each other there.
  --
  -- 2. The push's own advisory lock: one push at a time, whichever device
  --    sends it. Its key is not the v1 push's key.
  --
  -- 3. The send's advisory lock too. grocery_queue_send() locks queue rows
  --    in the order of its entries, not by id. A send that locks lines Y
  --    then X, and a push that locks X then Y, would deadlock, and
  --    Postgres would cancel one of them with 40P01. Holding the send's
  --    key means a send and a push never hold queue row locks at the same
  --    time. The two advisory locks cannot form a cycle: a send takes only
  --    its own key, and a push always takes its key before the send's.
  --    A send never waits on a device row, because it writes no device id.
  --
  -- 4. Queue rows, in one statement, in id order (the sort runs before
  --    the lock). Every row this push may change is locked here, before
  --    it reads or writes any line.
  --
  -- The pull cannot deadlock with this. It locks its device row first,
  -- then queue rows with `for update skip locked`, so it never waits on a
  -- row. A push may wait on rows that a pull holds, and that pull always
  -- finishes. The push never locks another device's row: it writes no
  -- claimed_device_id but null, and no purchase for another device.
  --
  -- Not covered: v1 grocery_sync_push() writes delivered_at on queue rows
  -- in no fixed order. No phone uses v1, and #300 removes it.

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_sync_push_v2', 0));
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_queue_send', 0));

  select coalesce(pg_catalog.array_agg(l.id), '{}') into v_locked
  from (
    select q.id
    from public.grocery_queue as q
    where q.id = any (v_ids)
       or q.id = any (v_delivered)
       or (not v_ack and q.status = 'on_list' and q.list_name = p_list)
       or (not v_ack and q.status = 'claimed' and q.claimed_device_id = device)
    order by q.id
    for update
  ) as l;

  -- -------------------------------------------------------------------
  -- Apply the state rules and record purchases, in one statement. `plan`
  -- reads each locked line as it was before this push.
  -- -------------------------------------------------------------------

  with items as (
    select u.key, u.id, u.title, u.done, u.done_at, u.n
    from rows from (
           pg_catalog.unnest(v_keys), pg_catalog.unnest(v_ids), pg_catalog.unnest(v_titles),
           pg_catalog.unnest(v_done), pg_catalog.unnest(v_done_ats)
         ) with ordinality as u(key, id, title, done, done_at, n)
  ),
  merged as (
    -- Two items for one line count once: open when any copy is open, with
    -- the latest completion date and the title of the first copy.
    select i.key,
           i.id,
           (pg_catalog.array_agg(i.title order by i.n) filter (where i.title is not null))[1]
             as title,
           pg_catalog.bool_and(i.done) as done,
           pg_catalog.max(i.done_at) as done_at
    from items as i
    group by i.key, i.id
  ),
  plan as (
    select q.id,
           q.status as old_status,
           q.canonical_ingredient_id,
           q.title as line_title,
           m.id is not null as seen,
           m.title as seen_title,
           coalesce(m.done, false) as done,
           m.done_at,
           (case
              when m.id is not null and m.done then 'bought'
              when m.id is not null then 'on_list'
              when q.id = any (v_delivered) and q.status in ('pending', 'claimed') then 'on_list'
              when q.id = any (v_delivered) then q.status::text
              when v_ack then q.status::text
              when q.status = 'on_list' and q.list_name = p_list then 'removed'
              when q.status = 'claimed' and q.claimed_device_id = device then 'pending'
              else q.status::text
            end)::public.grocery_line_status as new_status
    from public.grocery_queue as q
    left join merged as m on m.id = q.id
    where q.id = any (v_locked)
  ),
  moved as (
    update public.grocery_queue as q
    set status = p.new_status,
        status_at = case when p.new_status <> p.old_status then pg_catalog.now()
                         else q.status_at end,
        claimed_device_id = case when p.old_status = 'claimed' and p.new_status = 'pending'
                                 then null else q.claimed_device_id end,
        claimed_at = case when p.old_status = 'claimed' and p.new_status = 'pending'
                          then null else q.claimed_at end,
        list_name = case when p.seen or (p.new_status = 'on_list' and p.old_status <> 'on_list')
                         then p_list else q.list_name end,
        last_seen_at = case when p.seen then pg_catalog.now() else q.last_seen_at end,
        last_seen_title = case when p.seen then coalesce(p.seen_title, q.last_seen_title)
                               else q.last_seen_title end
    from plan as p
    where q.id = p.id
      and (p.seen or p.new_status <> p.old_status)
    returning p.old_status, p.new_status
  ),
  bought as (
    -- One purchase per line, ever. item_key 'q:<line id>' is unique per
    -- line, so the old unique (item_key, completed_at) cannot clash with
    -- another line, and v1 keys start with 'id:' or 't:'.
    insert into public.grocery_purchases
      (queue_id, canonical_ingredient_id, item_key, title, completed_at,
       completed_at_source, device_id)
    select p.id,
           p.canonical_ingredient_id,
           'q:' || p.id::text,
           p.line_title,
           -- A date in the future is cut to now.
           least(coalesce(p.done_at, pg_catalog.now()), pg_catalog.now()),
           case when p.done_at is null then 'observed' else 'reminders' end,
           device
    from plan as p
    where p.seen and p.done
    on conflict (queue_id) where queue_id is not null do nothing
    returning 1
  )
  select
    (select pg_catalog.count(*) from merged),
    (select pg_catalog.count(*) from plan as p where p.seen),
    (select pg_catalog.count(*) from moved as mv
     where mv.new_status = 'on_list' and mv.old_status in ('pending', 'claimed')),
    (select pg_catalog.count(*) from bought),
    (select pg_catalog.count(*) from moved as mv where mv.new_status = 'removed')
  into n_items, n_seen, n_delivered, n_bought, n_removed;

  select pg_catalog.count(*) into n_open
  from public.grocery_queue as q
  where q.status = 'on_list' and q.list_name = p_list;

  -- The device: the list name it reports now, and the expected name when
  -- it has none yet (the name it first reported).
  update public.grocery_devices as d
  set reported_list_name = p_list,
      reported_list_name_at = pg_catalog.now(),
      list_name = coalesce(d.list_name, p_list),
      last_used_at = pg_catalog.now(),
      last_push_at = pg_catalog.now()
  where d.id = device
  returning d.list_name into v_list;

  return pg_catalog.jsonb_build_object(
    'list', v_list,
    'listChanged', v_list is distinct from p_list,
    'seen', n_seen,
    'delivered', n_delivered,
    'bought', n_bought,
    'removed', n_removed,
    'unknown', n_items - n_seen,
    'open', n_open
  );
end;
$$;

comment on function public.grocery_sync_push_v2(text, text, jsonb, jsonb) is
  'For the grocery-sync Edge Function. Checks the device token hash (sync devices only), applies the v2 line state rules to the pushed items and delivered ids (a null items list means acknowledge only: delivered ids alone, no sightings, purchases, or removals), records at most one purchase per line, stores the reported list name on the device, and returns {list, listChanged, seen, delivered, bought, removed, unknown, open}. Raises SQLSTATE 28000 for an unknown, revoked, or non-sync device and 22023 for bad input.';

revoke execute on function public.grocery_sync_push_v2(text, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.grocery_sync_push_v2(text, text, jsonb, jsonb) to service_role;
