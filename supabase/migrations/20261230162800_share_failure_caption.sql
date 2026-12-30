-- A shared Instagram post that gives no recipe keeps its caption, and one
-- post has one open To fix item (#523).
--
-- recipes_record_failure() takes a new last argument, `caption`, with a
-- default, so the recipes Edge Function deployed before this migration, which
-- sends five arguments, keeps working. The old signature is dropped: two
-- functions would make a five-argument call ambiguous.
--
-- For an Instagram post link the function stores one form of the address
-- (no query or fragment) and finds an open item for the same post under any
-- form: /p/, /reel/, /reels/, or /tv/, with or without a query. It reuses that
-- item, adds what the item lacks, and gives it a better reason when this share
-- has one. Other links behave as before.
--
-- recipes_begin() also finds a saved post under any of those forms, so a
-- recipe saved earlier with a query in its address is not saved twice. Its
-- signature and answer do not change.

drop function public.recipes_record_failure(text, text, text, text, text);

create function public.recipes_record_failure(
  device_token_hash text,
  url text,
  reason text,
  summary text,
  shared_text text default null,
  caption text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- An Instagram post or reel address. Captures the kind and the post code.
  post_pattern constant text :=
    '^https?://(?:www\.|m\.)?instagram\.com/(?:(?!share/)[A-Za-z0-9._]{1,30}/)?(p|reel|reels|tv)/([A-Za-z0-9_-]{5,64})/?(?:[?#].*)?$';
  device uuid := public.recipes_device(device_token_hash);
  post text[];
  old_post text[];
  caption_text text;
  item_id uuid;
  old_detail jsonb;
  new_detail jsonb;
  better boolean;
begin
  if url is null or url !~* '^https?://' or pg_catalog.char_length(url) > 2000
     or reason is null or reason !~ '^[a-z0-9-]{1,40}$'
     or summary is null or summary !~ '\S' or pg_catalog.char_length(summary) > 300
     or pg_catalog.char_length(shared_text) > 10000 then
    raise exception 'failure is outside the limits' using errcode = '22023';
  end if;

  -- The caption is a stranger's text. Remove control, invisible, and
  -- direction characters (the set of captionForDetail in packages/core), then
  -- cut it. It is never refused, so the link is not lost.
  caption_text := pg_catalog.regexp_replace(
    pg_catalog.regexp_replace(pg_catalog.left(caption, 20000), '\r\n?', E'\n', 'g'),
    '[\u0001-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ufffe\uffff\U000e0000-\U000e007f]',
    '',
    'g'
  );
  caption_text := nullif(
    pg_catalog.btrim(
      pg_catalog.left(pg_catalog.btrim(caption_text, E' \t\n'), 5000),
      E' \t\n'
    ),
    ''
  );

  post := pg_catalog.regexp_match(url, post_pattern);
  if post is not null then
    url := 'https://www.instagram.com/'
      || case post[1] when 'reels' then 'reel' when 'tv' then 'p' else post[1] end
      || '/' || post[2] || '/';
  end if;

  update public.grocery_devices
  set last_used_at = pg_catalog.now()
  where id = device;

  -- One open item per link, and per Instagram post, is enough.
  select ai.id, ai.detail
  into item_id, old_detail
  from public.attention_items as ai
  where ai.kind = 'import_failed'
    and ai.resolved_at is null
    and (
      ai.detail ->> 'url' = url
      or (pg_catalog.regexp_match(ai.detail ->> 'url', post_pattern))[2] = post[2]
    )
  order by (ai.detail ? 'caption') desc, ai.created_at desc
  limit 1
  for update;

  if item_id is not null then
    if post is not null then
      -- This share says more when it read a caption the item lacks, or the
      -- item came from a web import, which has no source and no post reason.
      -- A reason that names where the recipe is beats "none found". An offer
      -- by message also beats "in the pictures", never the other way round.
      better := (
        not old_detail ? 'caption'
        and (caption_text is not null or not old_detail ? 'source')
      ) or (
        reason in ('recipe-by-message', 'recipe-in-images')
        and old_detail ->> 'reason' in ('no-recipe', 'recipe-not-parsed')
      ) or (
        reason = 'recipe-by-message' and old_detail ->> 'reason' = 'recipe-in-images'
      );
      -- Keys already on the item win: its text and caption are not replaced.
      new_detail := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'text', nullif(pg_catalog.btrim(shared_text), ''),
        'caption', caption_text
      )) || old_detail;
      old_post := pg_catalog.regexp_match(old_detail ->> 'url', post_pattern);
      if old_post is not null then
        new_detail := new_detail || pg_catalog.jsonb_build_object(
          'url',
          'https://www.instagram.com/'
            || case old_post[1] when 'reels' then 'reel' when 'tv' then 'p' else old_post[1] end
            || '/' || old_post[2] || '/'
        );
      end if;
      if better then
        new_detail := new_detail || pg_catalog.jsonb_build_object('reason', reason);
      end if;
      update public.attention_items as ai
      set detail = new_detail,
          summary = case
            when better then recipes_record_failure.summary
            else ai.summary
          end
      where ai.id = item_id
        and (ai.detail is distinct from new_detail or better);
    end if;
    return pg_catalog.jsonb_build_object('recorded', false);
  end if;

  insert into public.attention_items (kind, summary, detail, created_by)
  values (
    'import_failed',
    summary,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'url', url,
      'reason', reason,
      'source', 'share',
      'text', nullif(pg_catalog.btrim(shared_text), ''),
      'caption', caption_text
    )),
    null
  );
  return pg_catalog.jsonb_build_object('recorded', true);
end;
$$;
comment on function public.recipes_record_failure(text, text, text, text, text, text) is
  'For the recipes Edge Function. Checks the device (see recipes_device) and adds an open import_failed To fix item with detail {url, reason, source: "share", text, caption}. An open item with the same url, or for the same Instagram post, is reused: it gains a missing text or caption and a better reason. The caption is cleaned and cut to 5000 characters. Returns {recorded}. Raises SQLSTATE 28000, BR403, or 22023 (outside the limits).';

revoke execute on function public.recipes_record_failure(text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.recipes_record_failure(text, text, text, text, text, text)
  to service_role;

-- ---------------------------------------------------------------------
-- recipes_begin: the body of 20261129070000_share_replaces.sql, with one
-- change: a saved Instagram post is found under any form of its address.
-- ---------------------------------------------------------------------

create or replace function public.recipes_begin(device_token_hash text, source_urls text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  used integer;
  found jsonb;
  -- An Instagram post or reel address, as in recipes_record_failure().
  post_pattern constant text :=
    '^https?://(?:www\.|m\.)?instagram\.com/(?:(?!share/)[A-Za-z0-9._]{1,30}/)?(p|reel|reels|tv)/([A-Za-z0-9_-]{5,64})/?(?:[?#].*)?$';
  post_codes text[];
begin
  insert into public.recipes_rate_limits as r (device_id, window_start, request_count)
  values (device, pg_catalog.now(), 1)
  on conflict (device_id) do update
  set window_start = case
        when r.window_start <= pg_catalog.now() - interval '1 hour' then pg_catalog.now()
        else r.window_start
      end,
      request_count = case
        when r.window_start <= pg_catalog.now() - interval '1 hour' then 1
        else r.request_count + 1
      end
  returning r.request_count into used;

  if used > 30 then
    raise exception 'too many requests from this device' using errcode = '53400';
  end if;

  update public.grocery_devices
  set last_used_at = pg_catalog.now()
  where id = device;

  if source_urls is not null and pg_catalog.cardinality(source_urls) > 8 then
    raise exception 'too many source links' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.array_agg((pg_catalog.regexp_match(u, post_pattern))[2]), '{}')
  into post_codes
  from pg_catalog.unnest(source_urls) as u
  where u ~ post_pattern;

  select pg_catalog.jsonb_build_object(
    'id', rec.id,
    'title', rec.title,
    'edited', coalesce(public.recipe_is_edited(rec.id), true)
  )
  into found
  from public.recipes as rec
  where rec.source_url = any (coalesce(source_urls, '{}'))
     or (
       post_codes <> '{}'
       and (pg_catalog.regexp_match(rec.source_url, post_pattern))[2] = any (post_codes)
     )
  order by rec.updated_at desc, rec.id
  limit 1;

  return pg_catalog.jsonb_build_object('existing', found);
end;
$$;
comment on function public.recipes_begin(text, text[]) is
  'For the recipes Edge Function, before it fetches anything. Checks the device (see recipes_device), counts the request against the limit of 30 per device per hour, records last_used_at, and returns {existing: {id, title, edited} | null}: a saved recipe whose source_url is one of source_urls (at most 8) or names the same Instagram post, and whether it is edited (see recipe_is_edited). Raises SQLSTATE 28000, BR403, or 53400 (over the limit).';

revoke execute on function public.recipes_begin(text, text[])
  from public, anon, authenticated;
grant execute on function public.recipes_begin(text, text[]) to service_role;
