-- Match same-wording lines when the wording is the name (issue #174).
--
-- 20261116210000_match_same_wording.sql matches the other lines with the
-- same item only when the wording ends up as an alias ('added' or
-- 'kept'). When the wording is the ingredient's own name, no alias is
-- added, the result is 'none', and only the one line is matched. That is
-- the usual path in "New ingredients": "New ingredient" starts with the
-- name set to the wording, so "sumac" creates sumac and fixes one line.
--
-- This migration replaces match_ingredient_line() with the body of
-- 20261116210000_match_same_wording.sql and one change: it also matches
-- the other lines when the wording equals the chosen ingredient's name.
-- The app now sends the wording even then; the function still adds no
-- alias for it, and alias stays 'none'.
--
-- It also stops matching the other lines when the wording is the name of
-- a different ingredient. Those lines name that ingredient, so they must
-- not be matched to the chosen one, even when the wording was just added
-- as an alias of it.
--
-- Every other rule is unchanged: the other lines must have the same item,
-- no ingredient, and no fixed_at, and must not be the line acted on. Their
-- flag is cleared only when flag_only_unmatched is true and their latest
-- correction is not reported_wrong. They get no fixed_at and no record.
--
-- Same signature and return type, so create or replace keeps the function
-- and create_ingredient_for_line, which calls it, needs no change. The
-- views lines_to_fix and unmatched_wordings read the table, not this
-- function, so they need no change either: matched lines leave
-- unmatched_wordings because they now have an ingredient. The comment,
-- revoke, and grant are restated.

-- ---------------------------------------------------------------------
-- match_ingredient_line
-- ---------------------------------------------------------------------

-- The body of 20261116210000_match_same_wording.sql, with the change
-- above. Its notes, updated:
--
-- "Match to ingredient", in one transaction: point the line at the
-- ingredient, clear the flag, optionally remember the wording as an alias,
-- record the correction, and match the other lines worded the same way.
-- If any step fails, nothing changes.
--
-- The result is {"alias": ..., "also_matched": ...}. alias says what
-- happened to the wording:
--   'none'    no wording was given, or it is the ingredient's own name
--   'added'   the wording is now an alias of this ingredient
--   'kept'    the wording was already an alias of this ingredient
--   'taken'   the wording is an alias of another ingredient, so it was left
--             alone (the line is still fixed)
-- also_matched counts the other lines that were matched too. It is 0
-- unless the wording is the ingredient's own name or alias is 'added' or
-- 'kept', and it is 0 when the wording is the name of another ingredient.
--
-- An other line is matched when its item equals the wording, it has no
-- ingredient, and no person has fixed it (fixed_at is null). It gets the
-- ingredient but no fixed_at and no record. Its flag is cleared only when
-- flag_only_unmatched is true and its latest correction is not
-- reported_wrong (the same lookup as save_recipe); otherwise it stays
-- flagged for its other reason.
--
-- kind is matched_ingredient or new_ingredient. create_ingredient_for_line
-- passes new_ingredient. The app passes matched_ingredient.
--
-- It is `security invoker`, so row-level security applies as for direct
-- writes, to the chosen line and to the other lines. A line that does not
-- exist, or that row-level security hides, raises "ingredient line not
-- found".
create or replace function public.match_ingredient_line(
  line_id uuid,
  new_canonical_id uuid,
  add_alias text,
  kind public.correction_kind,
  correction jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  cleaned_alias text := nullif(pg_catalog.btrim(pg_catalog.lower(add_alias)), '');
  reasons text[];
  ingredient_name text;
  owner_id uuid;
  inserted_id uuid;
  alias_result text;
  matched_count integer := 0;
begin
  if kind is null or kind not in ('matched_ingredient', 'new_ingredient') then
    raise exception 'kind must be matched_ingredient or new_ingredient'
      using errcode = '22023';
  end if;
  if new_canonical_id is null then
    raise exception 'an ingredient is required' using errcode = '22023';
  end if;
  reasons := public.correction_context_reasons(correction);

  -- The fix. resolve_ingredient_line raises when the line is not visible,
  -- and the foreign key refuses an ingredient that does not exist. The
  -- alias is handled below, so this function can report what happened.
  perform public.resolve_ingredient_line(line_id, new_canonical_id, null);

  -- The record. It reads the line as it is now, so it comes after the fix.
  perform public.record_line_correction(
    line_id,
    kind,
    correction -> 'parsed',
    null,
    correction ->> 'parser_version',
    reasons
  );

  select ci.name into ingredient_name
  from public.canonical_ingredients as ci
  where ci.id = new_canonical_id;

  if cleaned_alias is null or cleaned_alias = ingredient_name then
    alias_result := 'none';
  else
    insert into public.ingredient_aliases (canonical_ingredient_id, alias)
    values (new_canonical_id, cleaned_alias)
    on conflict (alias) do nothing
    returning id into inserted_id;
    if inserted_id is not null then
      alias_result := 'added';
    else
      select ia.canonical_ingredient_id into owner_id
      from public.ingredient_aliases as ia
      where ia.alias = cleaned_alias;
      alias_result := case when owner_id = new_canonical_id then 'kept' else 'taken' end;
    end if;
  end if;

  -- The other lines with the same wording, when the wording names this
  -- ingredient or is its alias. Not when it is the name of another
  -- ingredient: those lines name that one. The line above already has an
  -- ingredient, so it is not among them.
  if cleaned_alias is not null
     and (cleaned_alias = ingredient_name or alias_result in ('added', 'kept'))
     and not exists (
       select 1
       from public.canonical_ingredients as ci
       where ci.name = cleaned_alias
         and ci.id <> new_canonical_id
     ) then
    update public.recipe_ingredients as ri
    set canonical_ingredient_id = new_canonical_id,
        needs_review = case
          when ri.flag_only_unmatched and coalesce((
            select pc.kind <> 'reported_wrong'
            from public.parse_corrections as pc
            where pc.recipe_id = ri.recipe_id
              and (
                pc.recipe_ingredient_id = ri.id
                or (
                  pc.recipe_ingredient_id is null
                  and pc.original_text = pg_catalog.left(ri.original_text, 300)
                )
              )
            order by pc.created_at desc, (pc.recipe_ingredient_id is not null) desc
            limit 1
          ), true) then false
          else ri.needs_review
        end
    where ri.item = cleaned_alias
      and ri.canonical_ingredient_id is null
      and ri.fixed_at is null
      and ri.id <> line_id;
    get diagnostics matched_count = row_count;
  end if;

  return pg_catalog.jsonb_build_object(
    'alias', alias_result,
    'also_matched', matched_count
  );
end;
$$;

comment on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb) is
  'Matches a line to a canonical ingredient in one transaction: sets the ingredient, clears needs_review, sets fixed_at, records a matched_ingredient or new_ingredient correction, and adds add_alias (trimmed, lowercase) as an alias unless it is blank, the ingredient''s own name, or already an alias. When the wording (trimmed, lowercase) is the ingredient''s own name, or the alias is added or already on this ingredient, and the wording is not the name of another ingredient, also sets the ingredient on every other visible line whose item equals the wording and that has no ingredient and no fixed_at; those lines get no fixed_at and no record, and their needs_review is cleared only when flag_only_unmatched is true and their latest correction is not reported_wrong. Returns {"alias": none|added|kept|taken, "also_matched": count}. Runs as the caller, so row-level security applies.';

revoke execute on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb)
  from public, anon, service_role;
grant execute on function public.match_ingredient_line(uuid, uuid, text, public.correction_kind, jsonb)
  to authenticated;
