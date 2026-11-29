-- Keep mine stays kept until the page changes (issue #432, item 3).
--
-- The share reads the page of an edited recipe and sends a fingerprint of
-- the recipe fields it read (SHA-256 hex of title, source name, servings,
-- active time, steps, and ingredient text; recipeReadingHash() in
-- packages/core/src/add-recipes/draft.ts). The "Imported again; replace?"
-- item stores it in detail.page_hash. A later share files a new item only
-- when its fingerprint differs from the one on the most recent item that
-- was resolved with Keep mine (detail.resolution = 'kept'; Replace and a
-- plain resolve do not count). No fingerprint (page unreadable, or an item
-- from before this change) files an item as before.
--
-- recipes_ask_replace() answers {recorded, reason}: reason is 'kept' when
-- nothing was filed because of Keep mine, and 'open' when an item is open
-- already. The share says "already saved" for 'kept'.
--
-- Both functions below get one more argument, with a default, so a caller
-- that does not send it still works. The old signatures are dropped first.
-- Grants are the same as before.

drop function public.recipes_ask_replace(text, uuid, text[]);
drop function public.recipes_file_replace_item(uuid, text);

create function public.recipes_file_replace_item(
  p_recipe_id uuid,
  p_url text,
  p_page_hash text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  found_title text;
  last_hash text;
begin
  select rec.title into found_title from public.recipes as rec where rec.id = p_recipe_id;
  if not found then
    return 'missing';
  end if;

  if exists (
    select 1
    from public.attention_items as ai
    where ai.kind = 'import_again'
      and ai.resolved_at is null
      and ai.recipe_id = p_recipe_id
  ) then
    return 'open';
  end if;

  -- Kept before, and the page is the same as then: stay quiet.
  if p_page_hash is not null then
    select ai.detail ->> 'page_hash' into last_hash
    from public.attention_items as ai
    where ai.kind = 'import_again'
      and ai.resolved_at is not null
      and ai.detail ->> 'resolution' = 'kept'
      and ai.recipe_id = p_recipe_id
    order by ai.created_at desc, ai.id desc
    limit 1;
    if last_hash is not null and last_hash = p_page_hash then
      return 'kept';
    end if;
  end if;

  insert into public.attention_items (kind, summary, detail, recipe_id, created_by)
  values (
    'import_again',
    pg_catalog.left(found_title, 100)
      || ' was shared again, and you have changed it here. Replace it with the new copy, or keep yours.',
    case
      when p_page_hash is null then
        pg_catalog.jsonb_build_object('url', p_url, 'reason', 'imported-again', 'source', 'share')
      else
        pg_catalog.jsonb_build_object(
          'url', p_url, 'reason', 'imported-again', 'source', 'share', 'page_hash', p_page_hash
        )
    end,
    p_recipe_id,
    null
  );
  return 'filed';
end;
$$;
comment on function public.recipes_file_replace_item(uuid, text, text) is
  'Internal. Adds an open import_again To fix item for the recipe unless one is open already, or unless p_page_hash equals detail.page_hash of the most recent import_again item for the recipe that was resolved with Keep mine (kept before, page unchanged). Stores p_page_hash in detail when given. Returns ''filed'', ''open'' (one is open already), ''kept'' (kept before, page unchanged), or ''missing'' (no such recipe).';
revoke execute on function public.recipes_file_replace_item(uuid, text, text)
  from public, anon, authenticated, service_role;

create function public.recipes_ask_replace(
  device_token_hash text,
  recipe_id uuid,
  source_urls text[],
  page_hash text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device uuid := public.recipes_device(device_token_hash);
  rec public.recipes;
  outcome text := 'none';
begin
  if recipe_id is null or source_urls is null
     or pg_catalog.cardinality(source_urls) not between 1 and 8
     or (page_hash is not null and page_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'replace request is outside the limits' using errcode = '22023';
  end if;

  update public.grocery_devices as d
  set last_used_at = pg_catalog.now()
  where d.id = device;

  -- The recipe must be saved with one of the addresses the share matched.
  -- The item keeps the saved address, never one the caller sent.
  select r.* into rec
  from public.recipes as r
  where r.id = recipes_ask_replace.recipe_id
    and r.source_url = any (recipes_ask_replace.source_urls);
  if not found then
    raise exception 'recipe not found' using errcode = 'P0002';
  end if;

  -- Only an edited recipe is asked about.
  if coalesce(public.recipe_is_edited(rec.id), false) then
    outcome := public.recipes_file_replace_item(rec.id, rec.source_url, recipes_ask_replace.page_hash);
  end if;
  return case outcome
    when 'filed' then pg_catalog.jsonb_build_object('recorded', true)
    else pg_catalog.jsonb_build_object('recorded', false, 'reason', outcome)
  end;
end;
$$;
comment on function public.recipes_ask_replace(text, uuid, text[], text) is
  'For the recipes Edge Function, when a shared page is already saved and the recipe is edited. Checks the device (see recipes_device); the recipe must have one of source_urls (1 to 8) as its address. page_hash is optional: a SHA-256 hex fingerprint of the recipe read from the page. Adds an open import_again To fix item for the recipe with detail {url: the saved address, reason, source: "share", page_hash when given}, unless one is open already, the recipe is not edited, or the fingerprint equals the one on the most recent item resolved with Keep mine. Returns {recorded} and, when nothing was filed, reason: kept, open, missing, or none (not edited). Raises SQLSTATE 28000, BR403, 22023 (outside the limits), or P0002 (no such recipe with that address).';
revoke execute on function public.recipes_ask_replace(text, uuid, text[], text)
  from public, anon, authenticated;
grant execute on function public.recipes_ask_replace(text, uuid, text[], text) to service_role;
