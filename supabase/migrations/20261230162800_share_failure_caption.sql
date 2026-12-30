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
-- form: /p/ or /reel/, with or without a query. It reuses that item, adds
-- what the item lacks, and gives it a better reason when this share has one.
-- Other links behave as before.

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
    '^https?://(?:www\.|m\.)?instagram\.com/(?:[A-Za-z0-9._]{1,30}/)?(p|reel)/([A-Za-z0-9_-]{5,64})/?(?:[?#].*)?$';
  device uuid := public.recipes_device(device_token_hash);
  post text[];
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
    url := 'https://www.instagram.com/' || post[1] || '/' || post[2] || '/';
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
      if old_detail ->> 'url' is not null then
        new_detail := new_detail || pg_catalog.jsonb_build_object(
          'url',
          pg_catalog.regexp_replace(
            old_detail ->> 'url', post_pattern, 'https://www.instagram.com/\1/\2/'
          )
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
