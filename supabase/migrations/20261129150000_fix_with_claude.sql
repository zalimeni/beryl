-- Fix with Claude (#467): one database call that saves a batch of fixes
-- from the connector's `fix_lines` tool.
--
-- Each fix is the same save the Fix line sheet makes for one line:
-- fix_ingredient_line() sets the reading, clears the flag, marks the line
-- fixed, and records a fixed_reading correction. Then the stored line text
-- and item are rewritten from the fields, as the sheet does. The whole batch
-- is one transaction, so it saves entirely or not at all.
--
-- The function runs as the caller (security invoker), with the member's own
-- token, so row-level security applies to every read and write. A line that
-- is not in lines_to_fix is refused: not flagged, already fixed, a new
-- wording that belongs to New ingredients, or not visible to the caller.
-- Nothing here reads or writes outside recipe_ingredients and
-- parse_corrections.

create function public.fix_lines_batch(fixes jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  fix jsonb;
  fixed_id uuid;
  fix_text text;
  fix_item text;
  total integer;
begin
  if fixes is null or pg_catalog.jsonb_typeof(fixes) <> 'array' then
    raise exception 'fixes must be a json array' using errcode = '22023';
  end if;
  total := pg_catalog.jsonb_array_length(fixes);
  if total < 1 or total > 50 then
    raise exception 'send 1 to 50 fixes' using errcode = '22023';
  end if;

  for fix in select f.value from pg_catalog.jsonb_array_elements(fixes) as f loop
    if pg_catalog.jsonb_typeof(fix) <> 'object'
       or pg_catalog.jsonb_typeof(fix -> 'line_id') is distinct from 'string'
       or pg_catalog.jsonb_typeof(fix -> 'original_text') is distinct from 'string'
       or coalesce(pg_catalog.jsonb_typeof(fix -> 'item'), 'missing') not in ('string', 'null') then
      raise exception 'each fix needs line_id, reading, correction, original_text, and item'
        using errcode = '22023';
    end if;
    fixed_id := (fix ->> 'line_id')::uuid;
    fix_text := fix ->> 'original_text';
    fix_item := fix ->> 'item';
    if char_length(fix_item) > 100 then
      raise exception 'item must be 100 characters or fewer' using errcode = '22023';
    end if;
    if char_length(fix_text) < 1 or char_length(fix_text) > 300 then
      raise exception 'line text must be 1 to 300 characters' using errcode = '22023';
    end if;

    -- Only a line that is in To fix. The view applies row-level security.
    if not exists (select 1 from public.lines_to_fix as l where l.id = fixed_id) then
      raise exception 'line is not in To fix' using errcode = 'P0002';
    end if;

    perform public.fix_ingredient_line(fixed_id, fix -> 'reading', fix -> 'correction');

    update public.recipe_ingredients as ri
    set original_text = fix_text,
        item = fix_item
    where ri.id = fixed_id;
    if not found then
      raise exception 'ingredient line not found' using errcode = 'P0002';
    end if;
  end loop;

  -- The same line twice would have been refused by the second pass, since
  -- the first fix took it out of lines_to_fix.
  return total;
end;
$$;

comment on function public.fix_lines_batch(jsonb) is
  'Saves 1 to 50 line fixes in one transaction. Each element has line_id, reading and correction (the arguments of fix_ingredient_line), original_text (the rebuilt line text, 1 to 300 characters), and item. A line that is not in lines_to_fix is refused, and nothing is saved. Runs as the caller, so row-level security applies. Returns the number of lines fixed.';

revoke execute on function public.fix_lines_batch(jsonb)
  from public, anon, service_role;
grant execute on function public.fix_lines_batch(jsonb) to authenticated;
