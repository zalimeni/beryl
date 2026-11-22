-- Grocery sync v2 pull (issue #126, part of #291).
--
-- grocery_sync_pull_v2() hands a phone the Beryl lines it should add to
-- Reminders, and claims them so that a second phone that pulls soon after
-- does not add them too. See docs/grocery-sync.md, "Pull response" and
-- "Line states".
--
-- - Lines in state pending, lines claimed by this device, lines whose
--   claimed device is gone (null), and lines whose claim is older than
--   10 minutes are returned, oldest first, up to the
--   cap. Each one is set to claimed for this device, now. Rows another
--   pull holds are skipped (for update skip locked).
-- - Title, notes, and url path match formatLineTitle() and
--   formatLineNotes() in packages/core/src/groceries/combine.ts.
-- - delivered_at and delivered_device_id are not written (#300 drops them).
-- - grocery_sync_pull() and grocery_sync_push() are unchanged.

-- ---------------------------------------------------------------------
-- grocery_format_notes: "via Beryl · Chilli, Dal"
-- ---------------------------------------------------------------------

-- Internal. Same text as formatLineNotes(): the marker, then the cleaned,
-- non-empty recipe titles in the order given, cut on a whole title with
-- an ellipsis to fit 500 characters.
create function public.grocery_format_notes(p_titles text[])
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  marker constant text := 'via Beryl';
  note_limit constant integer := 500;
  names text[] := '{}';
  t text;
  n text;
  full_text text;
  result text := marker;
  sep text := ' · ';
begin
  foreach t in array coalesce(p_titles, '{}'::text[]) loop
    n := pg_catalog.btrim(pg_catalog.regexp_replace(t, '\s+', ' ', 'g'));
    if n <> '' then
      names := pg_catalog.array_append(names, n);
    end if;
  end loop;

  if pg_catalog.cardinality(names) = 0 then
    return marker;
  end if;

  full_text := marker || ' · ' || pg_catalog.array_to_string(names, ', ');
  if pg_catalog.char_length(full_text) <= note_limit then
    return full_text;
  end if;

  foreach n in array names loop
    if pg_catalog.char_length(result || sep || n || '…') > note_limit then
      exit;
    end if;
    result := result || sep || n;
    sep := ', ';
  end loop;

  if result = marker then
    return marker || ' · …';
  end if;
  return result || '…';
end;
$$;
comment on function public.grocery_format_notes(text[]) is
  'Internal. The reminder notes for a Beryl line: "via Beryl", then " · " and the recipe titles joined with ", ", cut on a whole title with an ellipsis to fit 500 characters. Same text as formatLineNotes() in packages/core.';

revoke execute on function public.grocery_format_notes(text[])
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- grocery_sync_pull_v2
-- ---------------------------------------------------------------------

create function public.grocery_sync_pull_v2(p_token_hash text, p_max_items integer default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.grocery_sync_device(p_token_hash);
  cap integer := least(greatest(coalesce(p_max_items, 100), 1), 100);
  claim_ttl constant interval := interval '10 minutes';
  lines jsonb;
  has_more boolean;
begin
  if device is null then
    raise exception 'device not recognised' using errcode = '28000';
  end if;

  update public.grocery_devices
  set last_used_at = now(), last_pull_at = now()
  where id = device;

  -- One more than the cap tells whether more lines wait. Only the first
  -- `cap` are claimed. A row another pull holds is skipped, not waited
  -- for. The claim is one statement: update ... returning.
  with picked as (
    select gq.id, gq.created_at
    from public.grocery_queue as gq
    where gq.status = 'pending'
       or (gq.status = 'claimed'
           and (gq.claimed_device_id = device
                or gq.claimed_device_id is null
                or gq.claimed_at < now() - claim_ttl))
    order by gq.created_at, gq.id
    limit cap + 1
    for update skip locked
  ),
  ranked as (
    select p.id,
           pg_catalog.row_number() over (order by p.created_at, p.id) as rn
    from picked as p
  ),
  claimed as (
    update public.grocery_queue as gq
    set status = 'claimed',
        claimed_device_id = device,
        claimed_at = now(),
        -- status_at moves only when the status changes: a re-pull by the
        -- device that already holds the line leaves it alone.
        status_at = case when gq.status = 'claimed' and gq.claimed_device_id = device
                         then gq.status_at else now() end
    from ranked as r
    where gq.id = r.id and r.rn <= cap
    returning gq.id, gq.title, gq.amount_text, gq.url_path, gq.created_at
  )
  select
    coalesce(
      (select pg_catalog.jsonb_agg(
         pg_catalog.jsonb_build_object(
           'id', c.id,
           'title', case when nullif(c.amount_text, '') is not null
                         then c.title || ' · ' || c.amount_text
                         else c.title end,
           'notes', public.grocery_format_notes(array(
             select r.title
             from public.grocery_queue_recipes as qr
             join public.recipes as r on r.id = qr.recipe_id
             where qr.queue_id = c.id
             -- "C" collation sorts by code point, like JS sort() and the
             -- tests. The database default (en_US.UTF-8 in production)
             -- would order by locale and break the parity with
             -- formatLineNotes. Sort on the cleaned title, as the notes
             -- show it.
             order by pg_catalog.btrim(pg_catalog.regexp_replace(r.title, '\s+', ' ', 'g')) collate "C",
                      r.id)),
           'urlPath', coalesce(c.url_path, '/plan') || '?line=' || c.id)
         order by c.created_at, c.id)
       from claimed as c),
      '[]'::jsonb),
    (select pg_catalog.count(*) from picked) > cap
  into lines, has_more;

  return pg_catalog.jsonb_build_object('items', lines, 'more', has_more);
end;
$$;
comment on function public.grocery_sync_pull_v2(text, integer) is
  'For the grocery-sync Edge Function. Checks the device token hash (sync devices only), records the pull time, claims up to p_max_items (1 to 100) lines for the device, and returns {items: [{id, title, notes, urlPath}], more}. Lines: pending, claimed by this device, claimed by a deleted device, or claimed more than 10 minutes ago, oldest first. Raises SQLSTATE 28000 for an unknown, revoked, or non-sync device.';

revoke execute on function public.grocery_sync_pull_v2(text, integer)
  from public, anon, authenticated;
grant execute on function public.grocery_sync_pull_v2(text, integer) to service_role;
