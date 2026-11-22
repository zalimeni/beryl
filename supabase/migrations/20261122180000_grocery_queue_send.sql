-- grocery_queue_send(): queue reviewed grocery lines in one call (issue #296,
-- part of #291).
--
-- The review step ("Send to list", #22) sends every ticked group at once.
-- This function writes them in one transaction: new lines, amounts merged
-- into lines that are still pending, skips for whole and pantry items that
-- are already open, and the links to the recipes. Nobody has an insert
-- grant on grocery_queue (#295), so this is the only way in.
-- See docs/grocery-sync.md, "From a recipe to the list" (step 5).
--
-- Input: a JSON array of at most 200 entries. Each entry is
--   { "canonicalIngredientId"?: uuid, "itemNorm": text, "title": text,
--     "buyAs": "pantry" | "whole" | "measured", "amountText"?: text,
--     "amounts": [{ "quantity": number, "unit": text | null }],
--     "recipeIds": [uuid, ...1 to 50], "mergeInto"?: uuid }
-- Fields come from a buildGroceryDraft (#294) group: title is the group
-- name, and itemNorm is the normalised item text (the name in lower case,
-- singular), for a catalog group too, never the catalog uuid. This is the
-- meaning of grocery_queue.item_norm; the column comment in the #295
-- migration says the same in fewer words and is not edited, because that
-- migration has merged.
--
-- Merging replaces. A draft group holds only this send's amounts. For a
-- merge ("mergeInto" names a pending measured line) the caller sends the
-- combined amounts (the open line's amounts plus the group's, summed with
-- sumAmounts) and the combined amountText. The function stores what it is
-- given, so sending the same merge twice gives the same line. It cannot add
-- the amounts itself, because amountText is free text.
--
-- Stored amounts: amounts is '[]' when amountText is null (a whole line, or
-- a pantry line without "include amount"). Each stored amount is rebuilt
-- from its quantity and unit only, so any other key is dropped.
--
-- Output: { "queued": n, "merged": n, "skipped": n }.
--
-- Errors: 42501 when the caller is not a member, 22023 for bad input,
-- 23503 for a recipe or catalog ingredient that does not exist.

create function public.grocery_queue_send(p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_uuid constant text :=
    '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_entry jsonb;
  v_n integer;
  v_canon uuid;
  v_norm text;
  v_title text;
  v_kind public.grocery_buy_as;
  v_amount_text text;
  v_amounts jsonb;
  v_recipes uuid[];
  v_merge uuid;
  v_line uuid;
  v_found integer;
  v_queued integer := 0;
  v_merged integer := 0;
  v_skipped integer := 0;
begin
  if public.current_member_role() is null then
    raise exception 'Only members of the household can send grocery lines.'
      using errcode = '42501';
  end if;

  if p_lines is null or pg_catalog.jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Send the lines as a list.' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_lines) > 200 then
    raise exception 'Send at most 200 lines at a time.' using errcode = '22023';
  end if;

  -- One send at a time. Two sends of the same lines cannot both find "no
  -- open line" and insert twice, which a row lock alone cannot stop because
  -- there is no row yet to lock. The household is small, so one lock is
  -- enough. Only this lock is deadlock-safe. The row locks below are taken
  -- in entry order, so another writer that locks the same lines in another
  -- order could deadlock with a send, and Postgres would cancel one of the
  -- two with 40P01. The key differs from the one that the
  -- v1 push takes ('public.grocery_sync_push'), so the two never wait on
  -- each other.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.grocery_queue_send', 0));

  for v_entry, v_n in
    select e.value, e.ordinality::integer
    from pg_catalog.jsonb_array_elements(p_lines) with ordinality as e(value, ordinality)
    order by e.ordinality
  loop
    -- Each entry is checked just before it is written. A bad entry
    -- anywhere raises, and the whole call rolls back.
    if pg_catalog.jsonb_typeof(v_entry) <> 'object' then
      raise exception 'Line %: it must be an object.', v_n using errcode = '22023';
    end if;

    -- canonicalIngredientId
    if pg_catalog.jsonb_typeof(v_entry -> 'canonicalIngredientId') not in ('null', 'string') then
      raise exception 'Line %: the ingredient id must be text or null.', v_n
        using errcode = '22023';
    end if;
    v_canon := null;
    if v_entry ->> 'canonicalIngredientId' is not null then
      if v_entry ->> 'canonicalIngredientId' !~ c_uuid then
        raise exception 'Line %: the ingredient id is not valid.', v_n using errcode = '22023';
      end if;
      v_canon := (v_entry ->> 'canonicalIngredientId')::uuid;
      if not exists (select 1 from public.canonical_ingredients as ci where ci.id = v_canon) then
        raise exception 'Line %: that ingredient is not in the catalog.', v_n
          using errcode = '23503';
      end if;
    end if;

    -- itemNorm, title
    if pg_catalog.jsonb_typeof(v_entry -> 'itemNorm') is distinct from 'string'
       or v_entry ->> 'itemNorm' !~ '\S'
       or pg_catalog.char_length(v_entry ->> 'itemNorm') > 200 then
      raise exception 'Line %: the item name must be text of 1 to 200 characters.', v_n
        using errcode = '22023';
    end if;
    v_norm := v_entry ->> 'itemNorm';

    if pg_catalog.jsonb_typeof(v_entry -> 'title') is distinct from 'string'
       or v_entry ->> 'title' !~ '\S'
       or pg_catalog.char_length(v_entry ->> 'title') > 200 then
      raise exception 'Line %: the title must be text of 1 to 200 characters.', v_n
        using errcode = '22023';
    end if;
    v_title := v_entry ->> 'title';

    -- buyAs
    if pg_catalog.jsonb_typeof(v_entry -> 'buyAs') is distinct from 'string'
       or v_entry ->> 'buyAs' not in ('pantry', 'whole', 'measured') then
      raise exception 'Line %: buyAs must be pantry, whole, or measured.', v_n
        using errcode = '22023';
    end if;
    v_kind := (v_entry ->> 'buyAs')::public.grocery_buy_as;

    -- amountText: null for whole; up to 200 characters otherwise
    if pg_catalog.jsonb_typeof(v_entry -> 'amountText') not in ('null', 'string') then
      raise exception 'Line %: the amount must be text or null.', v_n using errcode = '22023';
    end if;
    v_amount_text := v_entry ->> 'amountText';
    if v_amount_text is not null then
      if v_kind = 'whole' then
        raise exception 'Line %: a whole item has no amount.', v_n using errcode = '22023';
      end if;
      if v_amount_text !~ '\S' or pg_catalog.char_length(v_amount_text) > 200 then
        raise exception 'Line %: the amount must be 1 to 200 characters.', v_n
          using errcode = '22023';
      end if;
    end if;

    -- amounts: a list of { quantity, unit }
    v_amounts := v_entry -> 'amounts';
    if pg_catalog.jsonb_typeof(v_amounts) is distinct from 'array'
       or pg_catalog.jsonb_array_length(v_amounts) > 20 then
      raise exception 'Line %: amounts must be a list of at most 20 amounts.', v_n
        using errcode = '22023';
    end if;
    if exists (
      select 1
      from pg_catalog.jsonb_array_elements(v_amounts) as a(value)
      where pg_catalog.jsonb_typeof(a.value) <> 'object'
         or pg_catalog.jsonb_typeof(a.value -> 'quantity') is distinct from 'number'
         or case
              when pg_catalog.jsonb_typeof(a.value -> 'quantity') = 'number'
              then (a.value ->> 'quantity')::numeric <= 0
              else true
            end
         or pg_catalog.jsonb_typeof(a.value -> 'unit') not in ('null', 'string')
         or pg_catalog.char_length(coalesce(a.value ->> 'unit', '')) > 50
    ) then
      raise exception 'Line %: each amount needs a quantity above 0 and a unit of text or null.',
        v_n using errcode = '22023';
    end if;

    -- recipeIds: 1 to 50 recipes. People do not type items, so every line
    -- serves at least one recipe.
    if pg_catalog.jsonb_typeof(v_entry -> 'recipeIds') is distinct from 'array'
       or pg_catalog.jsonb_array_length(v_entry -> 'recipeIds') not between 1 and 50 then
      raise exception 'Line %: recipeIds must be a list of 1 to 50 recipe ids.', v_n
        using errcode = '22023';
    end if;
    if exists (
      select 1
      from pg_catalog.jsonb_array_elements(v_entry -> 'recipeIds') as r(value)
      where pg_catalog.jsonb_typeof(r.value) <> 'string' or (r.value #>> '{}') !~ c_uuid
    ) then
      raise exception 'Line %: a recipe id is not valid.', v_n using errcode = '22023';
    end if;
    v_recipes := array(
      select distinct (r.value #>> '{}')::uuid
      from pg_catalog.jsonb_array_elements(v_entry -> 'recipeIds') as r(value)
    );
    select pg_catalog.count(*) into v_found
    from public.recipes as rc
    where rc.id = any (v_recipes);
    if v_found <> pg_catalog.cardinality(v_recipes) then
      raise exception 'Line %: one of its recipes no longer exists.', v_n
        using errcode = '23503';
    end if;

    -- mergeInto: only a measured line merges, so it is ignored otherwise.
    if pg_catalog.jsonb_typeof(v_entry -> 'mergeInto') not in ('null', 'string') then
      raise exception 'Line %: mergeInto must be an id or null.', v_n using errcode = '22023';
    end if;
    v_merge := null;
    if v_entry ->> 'mergeInto' is not null then
      if v_entry ->> 'mergeInto' !~ c_uuid then
        raise exception 'Line %: mergeInto is not a valid id.', v_n using errcode = '22023';
      end if;
      v_merge := (v_entry ->> 'mergeInto')::uuid;
    end if;

    -- Store what the line can show: no amounts without an amount text, and
    -- only the quantity and unit of each amount.
    if v_amount_text is null then
      v_amounts := '[]'::jsonb;
    else
      v_amounts := coalesce(
        (select pg_catalog.jsonb_agg(
                  pg_catalog.jsonb_build_object(
                    'quantity', a.value -> 'quantity',
                    'unit', a.value -> 'unit')
                  order by a.ordinality)
         from pg_catalog.jsonb_array_elements(v_amounts) with ordinality as a(value, ordinality)),
        '[]'::jsonb);
    end if;

    v_line := null;

    if v_kind in ('whole', 'pantry') then
      -- Already open, in any open state, with the same kind: skip, and
      -- link the recipes to that line. The lock keeps a phone from
      -- changing the line while we read it.
      select q.id into v_line
      from public.grocery_queue as q
      where q.status in ('pending', 'claimed', 'on_list')
        and q.buy_as = v_kind
        and case
              when v_canon is not null then q.canonical_ingredient_id = v_canon
              else q.canonical_ingredient_id is null and q.item_norm = v_norm
            end
      order by q.created_at, q.id
      limit 1
      for update;

      if v_line is not null then
        v_skipped := v_skipped + 1;
      end if;
    elsif v_merge is not null then
      -- Merge only while the line is pending and has the same key. Once a
      -- phone has it, the amount is already on its way, so insert instead.
      select q.id into v_line
      from public.grocery_queue as q
      where q.id = v_merge
        and q.status = 'pending'
        and q.buy_as = 'measured'
        and case
              when v_canon is not null then q.canonical_ingredient_id = v_canon
              else q.canonical_ingredient_id is null and q.item_norm = v_norm
            end
      for update;

      if v_line is not null then
        update public.grocery_queue as q
        set amounts = v_amounts,
            amount_text = v_amount_text
        where q.id = v_line;
        v_merged := v_merged + 1;
      end if;
    end if;

    if v_line is null then
      insert into public.grocery_queue
        (title, canonical_ingredient_id, item_norm, buy_as, amount_text, amounts, url_path,
         created_by)
      values (
        v_title, v_canon, v_norm, v_kind, v_amount_text, v_amounts,
        case
          when pg_catalog.cardinality(v_recipes) = 1 then '/recipes/' || v_recipes[1]::text
          else '/plan'
        end,
        (select auth.uid())
      )
      returning id into v_line;
      v_queued := v_queued + 1;
    end if;

    insert into public.grocery_queue_recipes (queue_id, recipe_id)
    select v_line, r
    from pg_catalog.unnest(v_recipes) as r
    on conflict do nothing;

    -- A pending line that now serves several recipes links to the plan.
    -- A line a phone already has keeps the link the phone was given.
    update public.grocery_queue as q
    set url_path = '/plan'
    where q.id = v_line
      and q.status = 'pending'
      and q.url_path is distinct from '/plan'
      and (select pg_catalog.count(*) from public.grocery_queue_recipes as l
           where l.queue_id = q.id) > 1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'queued', v_queued,
    'merged', v_merged,
    'skipped', v_skipped
  );
end;
$$;

comment on function public.grocery_queue_send(jsonb) is
  'Queues reviewed grocery lines in one transaction (#296). Members only. Adds new lines, merges measured amounts into a pending line, skips whole and pantry items that are already open, and links every line to its recipes. Returns {queued, merged, skipped}.';

revoke execute on function public.grocery_queue_send(jsonb) from public, anon, service_role;
grant execute on function public.grocery_queue_send(jsonb) to authenticated;
