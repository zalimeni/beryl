-- Text lines, line splits, and catalog ingredients for the connector (#515).
--
-- 1. recipe_ingredients.kind: 'ingredient' (the default) or 'text'. A text
--    line is a line of the recipe that is not an ingredient (a step, a
--    heading, a "1X 2X 3X" button, a calorie line, a credit). It stays on
--    the recipe as plain text. It is never flagged, has no ingredient, and
--    has no item, so To fix, New ingredients, "Match again", the grocery
--    review, and the catalog all leave it out. A check constraint holds
--    that, so no write can break it by accident.
-- 2. mark_lines_not_ingredient(): marks 1 to 50 To fix lines (or, from the
--    Fix line sheet, any ingredient lines) as text, in one transaction, and
--    records a reported_wrong correction for each. make_line_ingredient():
--    the undo. The line goes back to To fix for a person to read.
-- 3. split_ingredient_lines(): replaces 1 to 50 To fix lines by 2 to 4
--    lines each, in the same place, in one transaction. The caller reads
--    each part with the same parser and catalog as the recipe editor. It
--    records a line_edited correction for each old line.
-- 4. create_catalog_ingredients(): adds 1 to 50 catalog ingredients, with
--    optional aliases, in one transaction. A name or alias that already
--    exists is refused.
-- 5. save_recipe() keeps a text line a text line across an editor save: a
--    new line with the same original_text and occurrence as an old text
--    line stays text. The body is that of 20261126100000_drop_recipe_rating.sql
--    plus that one rule; same signature, return value, owner, security
--    invoker, search_path, and grants.
-- 6. recipe_list.missing_ingredients leaves text lines out.
-- 7. No correction of a marked line is exported (parse_corrections.never_export).
--
-- Every function runs as the caller (security invoker), so row-level
-- security applies to each read and write, and none writes anything but
-- recipe_ingredients, canonical_ingredients, ingredient_aliases, and
-- parse_corrections. Each
-- revokes execute from public, anon, and service_role and grants it to
-- authenticated.
--
-- Neither correction has a corrected reading. The export keeps the text of
-- a split line in its unlabelled file, unscored. It never gets the text of a
-- marked line (see the last section).
-- The caller sends the first reading (parsed, parser_version,
-- flag_reasons), as it does for fix_ingredient_line().

-- ---------------------------------------------------------------------
-- recipe_ingredients.kind
-- ---------------------------------------------------------------------

-- The table-level grants and row-level policies of recipe_ingredients
-- already cover a new column.
alter table public.recipe_ingredients
  add column kind text not null default 'ingredient';

alter table public.recipe_ingredients
  add constraint recipe_ingredients_kind_check
    check (kind in ('ingredient', 'text')),
  add constraint recipe_ingredients_text_line_plain
    check (
      kind = 'ingredient'
      or (not needs_review and canonical_ingredient_id is null and item is null)
    );

comment on column public.recipe_ingredients.kind is
  'ingredient (the default) or text. A text line is shown on the recipe as plain text and is left out of groceries, To fix, and the catalog. It is never flagged and has no ingredient or item (recipe_ingredients_text_line_plain).';

-- ---------------------------------------------------------------------
-- mark_lines_not_ingredient
-- ---------------------------------------------------------------------

-- By default, only a line that is in lines_to_fix (the connector never asks
-- for more). With only_to_fix false, any ingredient line the caller can
-- see, which is what the Fix line sheet offers on a line that is not
-- flagged. The view and the table apply row-level security, so a line the
-- caller cannot see is refused like any other. The reading columns
-- (quantity, unit, note) stay, so the undo can show what the line was.
--
-- `corrections` is an array with one first reading per line, in the order
-- of line_ids: parsed, parser_version, and flag_reasons. Each line gets a
-- reported_wrong correction (the parser read an ingredient where there is
-- none), which keeps the original text.
create function public.mark_lines_not_ingredient(
  line_ids uuid[],
  corrections jsonb,
  only_to_fix boolean default true
)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  total integer;
  line_id uuid;
  one jsonb;
  place integer := 0;
begin
  if line_ids is null then
    raise exception 'line_ids must be an array' using errcode = '22023';
  end if;
  total := coalesce(pg_catalog.cardinality(line_ids), 0);
  if total < 1 or total > 50 then
    raise exception 'send 1 to 50 lines' using errcode = '22023';
  end if;
  if pg_catalog.array_position(line_ids, null) is not null then
    raise exception 'each line needs an id' using errcode = '22023';
  end if;
  if (select pg_catalog.count(distinct x) from pg_catalog.unnest(line_ids) as x) <> total then
    raise exception 'each line may appear once' using errcode = '22023';
  end if;
  if corrections is null
     or pg_catalog.jsonb_typeof(corrections) <> 'array'
     or pg_catalog.jsonb_array_length(corrections) <> total then
    raise exception 'send one correction for each line' using errcode = '22023';
  end if;

  foreach line_id in array line_ids loop
    one := corrections -> place;
    place := place + 1;
    if pg_catalog.jsonb_typeof(one -> 'parsed') is distinct from 'object'
       or pg_catalog.jsonb_typeof(one -> 'parser_version') is distinct from 'string'
       or pg_catalog.jsonb_typeof(one -> 'flag_reasons') is distinct from 'array' then
      raise exception 'each correction needs parsed, parser_version, and flag_reasons'
        using errcode = '22023';
    end if;

    -- Checked before the record: a report flags its line, which would put
    -- a line that was not flagged into lines_to_fix.
    if not exists (
      select 1
      from public.recipe_ingredients as ri
      where ri.id = line_id
        and ri.kind = 'ingredient'
        and (
          not coalesce(only_to_fix, true)
          or exists (select 1 from public.lines_to_fix as l where l.id = ri.id)
        )
    ) then
      raise exception 'line cannot be marked' using errcode = 'P0002';
    end if;

    -- Before the change, so the record is of the line as it was.
    perform public.record_line_correction(
      line_id,
      'reported_wrong',
      one -> 'parsed',
      null,
      one ->> 'parser_version',
      array(select pg_catalog.jsonb_array_elements_text(one -> 'flag_reasons'))
    );

    update public.recipe_ingredients as ri
    set kind = 'text',
        needs_review = false,
        flag_only_unmatched = false,
        canonical_ingredient_id = null,
        item = null
    where ri.id = line_id;
    if not found then
      raise exception 'line cannot be marked' using errcode = 'P0002';
    end if;
  end loop;
  return total;
end;
$$;

comment on function public.mark_lines_not_ingredient(uuid[], jsonb, boolean) is
  'Marks 1 to 50 lines as text (not an ingredient) in one transaction: kind text, no flag, no ingredient, no item. Each line also gets a reported_wrong correction, from the matching element of corrections (parsed, parser_version, flag_reasons), which keeps the original text. Only a line that is in lines_to_fix is accepted, or with only_to_fix false any ingredient line; any other id, a text line, a line twice, or a line the caller cannot see raises P0002 or 22023 and nothing changes. Runs as the caller, so row-level security applies. Returns the number of lines marked.';

revoke execute on function public.mark_lines_not_ingredient(uuid[], jsonb, boolean)
  from public, anon, service_role;
grant execute on function public.mark_lines_not_ingredient(uuid[], jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- make_line_ingredient
-- ---------------------------------------------------------------------

-- The undo. The line is an ingredient again and is flagged, so it shows in
-- To fix (not in New ingredients: flag_only_unmatched is false) until a
-- person reads it. `line_item` is the item the parser reads from the
-- line's text, which the caller works out; it is stored lowercase with
-- spaces collapsed, null when blank.
create function public.make_line_ingredient(line_id uuid, line_item text)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  cleaned text;
begin
  if line_id is null then
    raise exception 'a line is required' using errcode = '22023';
  end if;
  cleaned := nullif(pg_catalog.btrim(pg_catalog.lower(
    pg_catalog.regexp_replace(coalesce(line_item, ''), '\s+', ' ', 'g')
  )), '');
  if pg_catalog.char_length(cleaned) > 100 then
    raise exception 'item must be 100 characters or fewer' using errcode = '22023';
  end if;

  update public.recipe_ingredients as ri
  set kind = 'ingredient',
      needs_review = true,
      flag_only_unmatched = false,
      item = cleaned
  where ri.id = line_id
    and ri.kind = 'text';
  if not found then
    raise exception 'line is not a text line' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.make_line_ingredient(uuid, text) is
  'Undoes mark_lines_not_ingredient for one line: kind ingredient, flagged (needs_review true, flag_only_unmatched false) so it returns to To fix, with item set to line_item (lowercase, spaces collapsed, null when blank, 100 characters at most). A line that is not a text line, or that the caller cannot see, raises P0002. Runs as the caller, so row-level security applies.';

revoke execute on function public.make_line_ingredient(uuid, text)
  from public, anon, service_role;
grant execute on function public.make_line_ingredient(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- split_ingredient_lines
-- ---------------------------------------------------------------------

-- `splits` is an array of 1 to 50 objects: line_id, correction (the first
-- reading: parsed, parser_version, flag_reasons), and parts, an array of
-- 2 to 4 objects with the keys of a row that save_recipe takes
-- (original_text, quantity, quantity_max, unit, canonical_ingredient_id,
-- note, needs_review, item, flag_only_unmatched). Each part is a new
-- line: no fixed_at, no buy-as override. It takes the old line's recipe
-- and section, and the old line's place: the lines after it move down.
-- The old line is deleted. Before that, it gets a line_edited correction,
-- which keeps its text. Its corrections stay, no longer linked to it, as
-- when the editor replaces a line.
--
-- The function does not read the parts: the caller built them with the
-- parser and the catalog, as the recipe editor does. Check constraints
-- and foreign keys refuse a value the table does not allow.
create function public.split_ingredient_lines(splits jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  one jsonb;
  total integer;
  part_count integer;
  target record;
  later record;
  part_text text;
begin
  if splits is null or pg_catalog.jsonb_typeof(splits) <> 'array' then
    raise exception 'splits must be a json array' using errcode = '22023';
  end if;
  total := pg_catalog.jsonb_array_length(splits);
  if total < 1 or total > 50 then
    raise exception 'send 1 to 50 splits' using errcode = '22023';
  end if;

  for one in select s.value from pg_catalog.jsonb_array_elements(splits) as s loop
    if pg_catalog.jsonb_typeof(one) <> 'object'
       or pg_catalog.jsonb_typeof(one -> 'line_id') is distinct from 'string'
       or pg_catalog.jsonb_typeof(one -> 'parts') is distinct from 'array'
       or pg_catalog.jsonb_typeof(one -> 'correction' -> 'parsed') is distinct from 'object'
       or pg_catalog.jsonb_typeof(one -> 'correction' -> 'parser_version')
         is distinct from 'string'
       or pg_catalog.jsonb_typeof(one -> 'correction' -> 'flag_reasons')
         is distinct from 'array' then
      raise exception 'each split needs line_id, correction, and parts' using errcode = '22023';
    end if;
    part_count := pg_catalog.jsonb_array_length(one -> 'parts');
    if part_count < 2 or part_count > 4 then
      raise exception 'split a line into 2 to 4 parts' using errcode = '22023';
    end if;
    for part_text in
      select p.value ->> 'original_text'
      from pg_catalog.jsonb_array_elements(one -> 'parts') as p
    loop
      if part_text is null
         or pg_catalog.char_length(pg_catalog.btrim(part_text)) < 1
         or pg_catalog.char_length(part_text) > 300 then
        raise exception 'each part needs line text of 1 to 300 characters'
          using errcode = '22023';
      end if;
    end loop;

    -- Only a line that is in To fix. The view applies row-level security.
    select ri.id, ri.recipe_id, ri."position", ri.section
    into target
    from public.recipe_ingredients as ri
    where ri.id = (one ->> 'line_id')::uuid
      and exists (select 1 from public.lines_to_fix as l where l.id = ri.id);
    if not found then
      raise exception 'line is not in To fix' using errcode = 'P0002';
    end if;

    -- While the old line still exists, so the record copies its text.
    perform public.record_line_correction(
      target.id,
      'line_edited',
      one -> 'correction' -> 'parsed',
      null,
      one -> 'correction' ->> 'parser_version',
      array(
        select pg_catalog.jsonb_array_elements_text(one -> 'correction' -> 'flag_reasons')
      )
    );

    -- Make room, last line first, so the unique position never clashes.
    for later in
      select ri.id, ri."position"
      from public.recipe_ingredients as ri
      where ri.recipe_id = target.recipe_id
        and ri."position" > target."position"
      order by ri."position" desc
    loop
      update public.recipe_ingredients as ri
      set "position" = later."position" + (part_count - 1)
      where ri.id = later.id;
    end loop;

    delete from public.recipe_ingredients as ri where ri.id = target.id;

    insert into public.recipe_ingredients (
      recipe_id, "position", section, original_text, quantity, quantity_max,
      unit, canonical_ingredient_id, note, needs_review, item,
      flag_only_unmatched
    )
    select
      target.recipe_id,
      target."position" + (e.ordinal - 1)::integer,
      target.section,
      pg_catalog.btrim(p.original_text),
      p.quantity,
      p.quantity_max,
      p.unit,
      p.canonical_ingredient_id,
      p.note,
      coalesce(p.needs_review, false),
      nullif(pg_catalog.btrim(pg_catalog.lower(
        pg_catalog.regexp_replace(p.item, '\s+', ' ', 'g')
      )), ''),
      coalesce(p.flag_only_unmatched, false)
    from pg_catalog.jsonb_array_elements(one -> 'parts') with ordinality as e(value, ordinal)
    cross join lateral pg_catalog.jsonb_to_record(e.value) as p(
      original_text text,
      quantity numeric,
      quantity_max numeric,
      unit text,
      canonical_ingredient_id uuid,
      note text,
      needs_review boolean,
      item text,
      flag_only_unmatched boolean
    )
    order by e.ordinal;
  end loop;

  return total;
end;
$$;

comment on function public.split_ingredient_lines(jsonb) is
  'Replaces 1 to 50 lines of To fix by 2 to 4 lines each, in one transaction. Each element has line_id, correction (parsed, parser_version, flag_reasons), and parts (2 to 4 objects with the row keys of save_recipe: original_text, quantity, quantity_max, unit, canonical_ingredient_id, note, needs_review, item, flag_only_unmatched). The parts take the old line''s recipe, section, and place; the lines after it move down; the old line gets a line_edited correction, which keeps its text, and is deleted. A line that is not in lines_to_fix (including one already split in this call) raises P0002; a bad shape raises 22023; nothing is saved then. Runs as the caller, so row-level security applies. Returns the number of lines split.';

revoke execute on function public.split_ingredient_lines(jsonb)
  from public, anon, service_role;
grant execute on function public.split_ingredient_lines(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- create_catalog_ingredients
-- ---------------------------------------------------------------------

-- `items` is an array of 1 to 50 objects: name (text, required), food_group
-- and shelf_life_class (enum labels, optional: the table defaults apply),
-- buy_as (pantry, whole, or measured, optional), and aliases (an array of
-- up to 10 texts, optional). Names and aliases are trimmed, spaces are
-- collapsed, and they are lowercased, as the New ingredient form does.
-- Each is 1 to 100 characters with no control character. A name or alias
-- that is already a name or alias (in the catalog or earlier in the same
-- call) raises 23505, and nothing is saved.
--
-- Returns an array of {id, name}, in order.
create function public.create_catalog_ingredients(items jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  one jsonb;
  total integer;
  wanted text;
  alias_list text[];
  one_alias text;
  new_id uuid;
  made jsonb := '[]'::jsonb;
begin
  if items is null or pg_catalog.jsonb_typeof(items) <> 'array' then
    raise exception 'items must be a json array' using errcode = '22023';
  end if;
  total := pg_catalog.jsonb_array_length(items);
  if total < 1 or total > 50 then
    raise exception 'send 1 to 50 ingredients' using errcode = '22023';
  end if;

  for one in select i.value from pg_catalog.jsonb_array_elements(items) as i loop
    if pg_catalog.jsonb_typeof(one) <> 'object'
       or pg_catalog.jsonb_typeof(one -> 'name') is distinct from 'string'
       or coalesce(pg_catalog.jsonb_typeof(one -> 'aliases'), 'array') <> 'array' then
      raise exception 'each ingredient needs a name' using errcode = '22023';
    end if;
    wanted := pg_catalog.lower(pg_catalog.btrim(
      pg_catalog.regexp_replace(one ->> 'name', '\s+', ' ', 'g')
    ));
    if wanted = '' or pg_catalog.char_length(wanted) > 100
       or wanted ~ '[\u0001-\u001f\u007f-\u009f]' then
      raise exception 'name must be 1 to 100 characters, without control characters'
        using errcode = '22023';
    end if;

    -- Counted and checked as sent, before repeats are removed.
    if pg_catalog.jsonb_array_length(coalesce(one -> 'aliases', '[]'::jsonb)) > 10 then
      raise exception 'give at most 10 aliases' using errcode = '22023';
    end if;
    if exists (
      select 1
      from pg_catalog.jsonb_array_elements(coalesce(one -> 'aliases', '[]'::jsonb)) as a
      where pg_catalog.jsonb_typeof(a.value) <> 'string'
    ) then
      raise exception 'each alias must be text' using errcode = '22023';
    end if;
    select coalesce(pg_catalog.array_agg(distinct pg_catalog.lower(pg_catalog.btrim(
             pg_catalog.regexp_replace(a.value, '\s+', ' ', 'g')
           ))), '{}')
    into alias_list
    from pg_catalog.jsonb_array_elements_text(coalesce(one -> 'aliases', '[]'::jsonb)) as a;
    foreach one_alias in array alias_list loop
      if one_alias = '' or pg_catalog.char_length(one_alias) > 100
         or one_alias ~ '[\u0001-\u001f\u007f-\u009f]' or one_alias = wanted then
        raise exception 'an alias must be 1 to 100 characters, different from the name'
          using errcode = '22023';
      end if;
    end loop;

    -- A name or alias is used once across names and aliases.
    if exists (select 1 from public.canonical_ingredients as ci where ci.name = wanted)
       or exists (select 1 from public.ingredient_aliases as ia where ia.alias = wanted)
       or exists (
         select 1 from public.canonical_ingredients as ci where ci.name = any (alias_list)
       )
       or exists (
         select 1 from public.ingredient_aliases as ia where ia.alias = any (alias_list)
       ) then
      raise exception 'that name or alias already exists' using errcode = '23505';
    end if;

    insert into public.canonical_ingredients (name, food_group, shelf_life_class, buy_as)
    values (
      wanted,
      coalesce((one ->> 'food_group')::public.food_group, 'other'),
      coalesce((one ->> 'shelf_life_class')::public.shelf_life_class, 'long_life'),
      (one ->> 'buy_as')::public.grocery_buy_as
    )
    returning id into new_id;

    insert into public.ingredient_aliases (canonical_ingredient_id, alias)
    select new_id, a from pg_catalog.unnest(alias_list) as a;

    made := made || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('id', new_id, 'name', wanted)
    );
  end loop;

  return made;
end;
$$;

comment on function public.create_catalog_ingredients(jsonb) is
  'Adds 1 to 50 catalog ingredients in one transaction. Each element has name, and optionally food_group, shelf_life_class, buy_as (pantry, whole, or measured), and aliases (up to 10). Names and aliases are trimmed, collapsed, and lowercased, 1 to 100 characters, with no control character. A name or alias that already exists as a name or an alias, in the catalog or earlier in the call, raises 23505; a bad shape or value raises 22023 or 22P02. Nothing is saved then. Runs as the caller, so row-level security applies (admins and editors). Returns an array of {id, name}.';

revoke execute on function public.create_catalog_ingredients(jsonb)
  from public, anon, service_role;
grant execute on function public.create_catalog_ingredients(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- save_recipe
-- ---------------------------------------------------------------------

create or replace function public.save_recipe(recipe jsonb, ingredients jsonb)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  fields record;
  saved_id uuid;
  kept jsonb;
  kept_buy jsonb;
  kept_text jsonb;
begin
  if recipe is null or pg_catalog.jsonb_typeof(recipe) <> 'object' then
    raise exception 'recipe must be a json object'
      using errcode = '22023';
  end if;
  -- A null array is refused on purpose. Treating it as "no lines" would
  -- wipe a recipe's ingredients by mistake.
  if ingredients is null or pg_catalog.jsonb_typeof(ingredients) <> 'array' then
    raise exception 'ingredients must be a json array'
      using errcode = '22023';
  end if;

  -- An optional "buyAs" key on a line is null or one of the grocery_buy_as
  -- values. Anything else is refused before a row is written.
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(ingredients) as e(line)
    where pg_catalog.jsonb_typeof(e.line) = 'object'
      and e.line ? 'buyAs'
      and pg_catalog.jsonb_typeof(e.line -> 'buyAs') <> 'null'
      and (
        pg_catalog.jsonb_typeof(e.line -> 'buyAs') <> 'string'
        or (e.line ->> 'buyAs') <> all (
          pg_catalog.enum_range(null::public.grocery_buy_as)::text[]
        )
      )
  ) then
    raise exception 'buyAs must be null, pantry, whole, or measured'
      using errcode = '22023';
  end if;

  -- Only these keys are read. Any other key is ignored.
  select r.* into fields
  from pg_catalog.jsonb_to_record(recipe) as r(
    id uuid,
    title text,
    source_name text,
    source_url text,
    servings integer,
    steps text[],
    notes text,
    active_minutes integer,
    unattended_minutes integer,
    role public.recipe_role,
    status public.recipe_status,
    reviewed boolean,
    exclude_from_fixtures boolean,
    tags text[],
    courses public.recipe_course[]
  );

  if fields.id is null then
    insert into public.recipes (
      title, source_name, source_url, servings, steps, notes,
      active_minutes, unattended_minutes, role, status, reviewed_at,
      exclude_from_fixtures, tags, courses
    )
    values (
      fields.title,
      fields.source_name,
      fields.source_url,
      fields.servings,
      coalesce(fields.steps, '{}'),
      fields.notes,
      fields.active_minutes,
      fields.unattended_minutes,
      coalesce(fields.role, 'either'),
      coalesce(fields.status, 'to_try'),
      case when coalesce(fields.reviewed, false) then pg_catalog.now() end,
      coalesce(fields.exclude_from_fixtures, false),
      coalesce(fields.tags, '{}'),
      coalesce(fields.courses, '{}')
    )
    returning id into saved_id;
  else
    -- Every field is written. A missing key clears the field, except role,
    -- status, steps, exclude_from_fixtures, tags, and courses, which keep their
    -- current value (steps: or an empty list), and reviewed_at, which
    -- changes only when "reviewed" is true.
    update public.recipes as rec
    set title = fields.title,
        source_name = fields.source_name,
        source_url = fields.source_url,
        servings = fields.servings,
        steps = coalesce(fields.steps, rec.steps),
        notes = fields.notes,
        active_minutes = fields.active_minutes,
        unattended_minutes = fields.unattended_minutes,
        role = coalesce(fields.role, rec.role),
        status = coalesce(fields.status, rec.status),
        reviewed_at = case
          when coalesce(fields.reviewed, false) then pg_catalog.now()
          else rec.reviewed_at
        end,
        exclude_from_fixtures = coalesce(fields.exclude_from_fixtures, rec.exclude_from_fixtures),
        tags = coalesce(fields.tags, rec.tags),
        courses = coalesce(fields.courses, rec.courses)
    where rec.id = fields.id
    returning rec.id into saved_id;

    -- No row means the id does not exist, or row-level security hides it.
    if not found then
      raise exception 'recipe not found'
        using errcode = 'P0002';
    end if;
  end if;

  -- The old lines a person fixed, and the old flagged lines whose latest
  -- correction is a report, keyed by (original_text, occurrence). The
  -- latest correction links to the line, or is unlinked with the line's
  -- text (the line it named was replaced by an earlier save). The trigger
  -- on parse_corrections stores the text cut to 300 characters.
  -- A new recipe has none.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'original_text', old.original_text,
           'occurrence', old.occurrence,
           'quantity', old.quantity,
           'quantity_max', old.quantity_max,
           'unit', old.unit,
           'note', old.note,
           'canonical_ingredient_id', old.canonical_ingredient_id,
           'needs_review', old.needs_review,
           'fixed_at', old.fixed_at,
           'reported', old.fixed_at is null
         )), '[]'::jsonb)
  into kept
  from (
    select ri.*,
           pg_catalog.row_number() over (
             partition by ri.original_text order by ri."position"
           ) as occurrence,
           (
             select pc.kind
             from public.parse_corrections as pc
             where pc.recipe_id = saved_id
               and (
                 pc.recipe_ingredient_id = ri.id
                 or (
                   pc.recipe_ingredient_id is null
                   and pc.original_text = pg_catalog.left(ri.original_text, 300)
                 )
               )
             order by pc.created_at desc, (pc.recipe_ingredient_id is not null) desc
             limit 1
           ) as latest_kind
    from public.recipe_ingredients as ri
    where ri.recipe_id = saved_id
  ) as old
  where old.fixed_at is not null
     or (old.needs_review and old.latest_kind = 'reported_wrong');

  -- The old lines that carry a buy-as override, keyed like the fixed lines.
  -- A new line that sends no "buyAs" key takes the override of the old line
  -- with the same key. A line that sends the key, even as null, takes what
  -- it sent.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'original_text', old.original_text,
           'occurrence', old.occurrence,
           'buy_as', old.buy_as
         )), '[]'::jsonb)
  into kept_buy
  from (
    select ri.original_text, ri.buy_as,
           pg_catalog.row_number() over (
             partition by ri.original_text order by ri."position"
           ) as occurrence
    from public.recipe_ingredients as ri
    where ri.recipe_id = saved_id
  ) as old
  where old.buy_as is not null;

  -- The old text lines (not an ingredient), keyed like the fixed lines. A
  -- new line with the same key stays a text line, whatever the caller
  -- sent: no flag, no ingredient, no item.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'original_text', old.original_text,
           'occurrence', old.occurrence
         )), '[]'::jsonb)
  into kept_text
  from (
    select ri.original_text, ri.kind,
           pg_catalog.row_number() over (
             partition by ri.original_text order by ri."position"
           ) as occurrence
    from public.recipe_ingredients as ri
    where ri.recipe_id = saved_id
  ) as old
  where old.kind = 'text';

  delete from public.recipe_ingredients as ri
  where ri.recipe_id = saved_id;

  -- A missing "position" falls back to the line's place in the array.
  -- A line that matches a kept fixed line takes its reading, flag, and
  -- fixed_at. A line that matches a kept reported line takes what the
  -- caller sent, but stays flagged. Every other line takes what the
  -- caller sent. section, item, and flag_only_unmatched always come from
  -- the caller: they describe the parse of the text, which is the same for
  -- a kept line. item is stored lowercase, spaces collapsed, null if blank.
  insert into public.recipe_ingredients (
    recipe_id, "position", section, original_text, quantity, quantity_max,
    unit, canonical_ingredient_id, note, needs_review, fixed_at,
    item, flag_only_unmatched, buy_as, kind
  )
  select
    saved_id,
    n."position",
    n.section,
    n.original_text,
    case when k.fixed_at is null then n.quantity else k.quantity end,
    case when k.fixed_at is null then n.quantity_max else k.quantity_max end,
    case when k.fixed_at is null then n.unit else k.unit end,
    case
      when t.original_text is not null then null
      when k.fixed_at is null then n.canonical_ingredient_id
      else k.canonical_ingredient_id
    end,
    case when k.fixed_at is null then n.note else k.note end,
    case
      when t.original_text is not null then false
      when k.fixed_at is not null then k.needs_review
      when k.reported then true
      else n.needs_review
    end,
    k.fixed_at,
    case
      when t.original_text is not null then null
      else nullif(pg_catalog.btrim(pg_catalog.lower(
        pg_catalog.regexp_replace(n.item, '\s+', ' ', 'g')
      )), '')
    end,
    n.flag_only_unmatched and t.original_text is null,
    case
      when n.has_buy_as then n.buy_as::public.grocery_buy_as
      else b.buy_as::public.grocery_buy_as
    end,
    case when t.original_text is not null then 'text' else 'ingredient' end
  from (
    select
      coalesce(i."position", (i.ordinal - 1)::integer) as "position",
      i.section,
      i.original_text,
      i.quantity,
      i.quantity_max,
      i.unit,
      i.canonical_ingredient_id,
      i.note,
      coalesce(i.needs_review, false) as needs_review,
      i.item,
      coalesce(i.flag_only_unmatched, false) as flag_only_unmatched,
      i.ordinal,
      coalesce(pg_catalog.jsonb_typeof(raw.line) = 'object' and raw.line ? 'buyAs', false)
        as has_buy_as,
      i."buyAs" as buy_as,
      pg_catalog.row_number() over (
        partition by i.original_text
        order by coalesce(i."position", (i.ordinal - 1)::integer), i.ordinal
      ) as occurrence
    from rows from (
      pg_catalog.jsonb_to_recordset(ingredients) as (
        "position" integer,
        section text,
        original_text text,
        quantity numeric,
        quantity_max numeric,
        unit text,
        canonical_ingredient_id uuid,
        note text,
        needs_review boolean,
        item text,
        flag_only_unmatched boolean,
        "buyAs" text
      )
    ) with ordinality as i(
      "position", section, original_text, quantity, quantity_max,
      unit, canonical_ingredient_id, note, needs_review, item,
      flag_only_unmatched, "buyAs", ordinal
    )
    left join pg_catalog.jsonb_array_elements(ingredients) with ordinality
      as raw(line, ordinal) on raw.ordinal = i.ordinal
  ) as n
  left join pg_catalog.jsonb_to_recordset(kept) as k(
    original_text text,
    occurrence bigint,
    quantity numeric,
    quantity_max numeric,
    unit text,
    note text,
    canonical_ingredient_id uuid,
    needs_review boolean,
    fixed_at timestamptz,
    reported boolean
  ) on k.original_text = n.original_text and k.occurrence = n.occurrence
  left join pg_catalog.jsonb_to_recordset(kept_buy) as b(
    original_text text,
    occurrence bigint,
    buy_as text
  ) on b.original_text = n.original_text and b.occurrence = n.occurrence
  left join pg_catalog.jsonb_to_recordset(kept_text) as t(
    original_text text,
    occurrence bigint
  ) on t.original_text = n.original_text and t.occurrence = n.occurrence
  order by n.ordinal;

  return saved_id;
end;
$$;

comment on function public.save_recipe(jsonb, jsonb) is
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. A new line with the same original_text and occurrence (its place among lines with that text, by position) as an old line with fixed_at set keeps that line''s quantity, quantity_max, unit, note, canonical_ingredient_id, needs_review, and fixed_at. A new line that matches, by the same key, an old line that is flagged, has no fixed_at, and whose latest correction (linked to it, or unlinked with its text) is reported_wrong takes the given reading but stays flagged. Each line also stores item (lowercase, spaces collapsed, null when blank) and flag_only_unmatched (default false) as given, kept lines included. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. The optional key tags (an array of text) sets the tags: absent or null means unchanged on update and none on insert. The optional key courses (an array of recipe_course values) sets the courses the same way: absent or null means unchanged on update and none on insert. Each line may carry buyAs: absent keeps the override of the old line with the same original_text and occurrence, null clears it, pantry, whole, or measured sets it, and any other value raises 22023. Runs as the caller, so row-level security applies. A new line with the same original_text and occurrence as an old text line (kind text) stays a text line: no flag, no ingredient, no item. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- View: recipe_list
-- ---------------------------------------------------------------------

-- The view of 20261130021500_recipe_list_source.sql with one change:
-- missing_ingredients ignores text lines, so a recipe made only of text
-- lines is missing ingredients. needs_review is unchanged.

create or replace view public.recipe_list
with (security_invoker = true) as
  select
    rec.id,
    rec.title,
    rec.status,
    rec.role,
    rec.active_minutes,
    rec.unattended_minutes,
    rec.reviewed_at,
    rec.updated_at,
    (
      exists (
        select 1
        from public.recipe_ingredients as fl
        where fl.recipe_id = rec.id
          and fl.needs_review
      )
      or not exists (
        select 1
        from public.recipe_ingredients as il
        where il.recipe_id = rec.id
          and pg_catalog.btrim(il.original_text) <> ''
      )
      or not exists (
        select 1
        from pg_catalog.unnest(rec.steps) as st(step)
        where pg_catalog.btrim(st.step) <> ''
      )
    ) as needs_review,
    pg_catalog.lower(
      pg_catalog.concat_ws(
        ' ',
        rec.title,
        coalesce(rec.source_name, ''),
        coalesce(rec.notes, ''),
        coalesce(
          (
            select pg_catalog.string_agg(ri.original_text, ' ' order by ri."position")
            from public.recipe_ingredients as ri
            where ri.recipe_id = rec.id
          ),
          ''
        )
      )
    ) as search_text,
    rec.tags,
    rec.courses,
    rec.image_path,
    (
      exists (
        select 1
        from public.recipe_ingredients as fl
        where fl.recipe_id = rec.id
          and fl.needs_review
      )
      and not exists (
        select 1
        from public.lines_to_fix as l
        where l.recipe_id = rec.id
      )
    ) as unmatched_only,
    not exists (
      select 1
      from public.recipe_ingredients as il
      where il.recipe_id = rec.id
        and il.kind <> 'text'
        and pg_catalog.btrim(il.original_text) <> ''
    ) as missing_ingredients,
    not exists (
      select 1
      from pg_catalog.unnest(rec.steps) as st(step)
      where pg_catalog.btrim(st.step) <> ''
    ) as missing_steps,
    rec.created_at,
    coalesce(
      (
        select rs.source_kind
        from public.recipe_sources as rs
        where rs.recipe_id = rec.id
      ),
      (
        select ir.source
        from public.import_run_recipes as irr
        join public.import_runs as ir on ir.id = irr.run_id
        where irr.recipe_id = rec.id
          and irr.kind = 'created'
      ),
      case
        when pg_catalog.btrim(coalesce(rec.source_url, '')) <> '' then 'link'
      end
    ) as source_kind
  from public.recipes as rec;

revoke all on table public.recipe_list
  from public, anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.created_at is
  'When the recipe was added. For an import this is the import date. The list sorts by it.';
comment on column public.recipe_list.source_kind is
  'Where the recipe came from: link, paprika, instagram, or shared, or null for a recipe added by hand. From its recipe_sources row, else the import run that created it, else link when source_url is set. The list filters on it.';

-- ---------------------------------------------------------------------
-- Marked lines stay out of shared test data
-- ---------------------------------------------------------------------

-- A line marked "not an ingredient" can be a credit that names a person, and
-- exported lines go into a repo that may become public. So no correction of
-- such a line is ever exported. exportable alone cannot hold that, because
-- recipes_sync_corrections_exportable sets it again from the recipe's
-- switch. never_export is the lasting mark: whenever it is true, a trigger
-- keeps exportable false. No API role can set or clear it.
alter table public.parse_corrections
  add column never_export boolean not null default false;

comment on column public.parse_corrections.never_export is
  'True for a correction of a line that is, or was, marked not an ingredient (recipe_ingredients.kind text). Such a row is never exportable, whatever the recipe''s exclude_from_fixtures says. Set by triggers only.';

-- On insert, a correction of a text line (such as an editor rewrite of one)
-- is marked. On insert and update, a marked row is not exportable. The name
-- sorts after parse_corrections_before_insert, so it runs after it.
create function public.parse_corrections_never_export()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and exists (
    select 1
    from public.recipe_ingredients as ri
    where ri.id = new.recipe_ingredient_id
      and ri.kind = 'text'
  ) then
    new.never_export := true;
  end if;
  if new.never_export then
    new.exportable := false;
  end if;
  return new;
end;
$$;

comment on function public.parse_corrections_never_export() is
  'Trigger function. Sets never_export on a new correction of a text line, and keeps exportable false on every row with never_export.';

revoke execute on function public.parse_corrections_never_export()
  from public, anon, authenticated, service_role;

create trigger parse_corrections_never_export
  before insert or update on public.parse_corrections
  for each row execute function public.parse_corrections_never_export();

-- When a line becomes a text line, its earlier corrections are marked too:
-- those linked to it, and those of the same recipe with the same text, which
-- an earlier editor save unlinked. It runs as the function owner, because
-- API roles cannot update parse_corrections.
create function public.recipe_ingredients_keep_text_private()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.parse_corrections as pc
  set never_export = true
  where pc.recipe_ingredient_id = new.id
     or (
       pc.recipe_id = new.recipe_id
       and pc.original_text = pg_catalog.left(new.original_text, 300)
     );
  return null;
end;
$$;

comment on function public.recipe_ingredients_keep_text_private() is
  'Trigger function. When a line is a text line, sets never_export on its corrections and on those of its recipe with the same text.';

revoke execute on function public.recipe_ingredients_keep_text_private()
  from public, anon, authenticated, service_role;

create trigger recipe_ingredients_keep_text_private
  after insert or update of kind on public.recipe_ingredients
  for each row
  when (new.kind = 'text')
  execute function public.recipe_ingredients_keep_text_private();

-- Shared import fixes carry a copy of the corrections in the feedback
-- payload, perhaps made before the line was marked. The view of
-- 20261129203000_fixture_export_import_fixes.sql with one more rule: a
-- correction whose text is that of a never_export row of the same recipe is
-- left out.
create or replace view fixture_export_api.fixture_export_import_fixes as
  select
    c ->> 'original_text' as original_text,
    c -> 'parsed' as parsed,
    c -> 'corrected' as corrected,
    c ->> 'kind' as kind,
    c ->> 'parser_version' as parser_version,
    c -> 'flag_reasons' as flag_reasons,
    left(c ->> 'created_at', 10) as created_on,
    (f.created_at at time zone 'UTC')::date as shared_on
  from public.feedback as f
  join public.recipes as r on r.id = f.recipe_id
  cross join lateral jsonb_array_elements(
    case
      when jsonb_typeof(f.payload -> 'corrections') = 'array' then f.payload -> 'corrections'
      else '[]'::jsonb
    end
  ) as c
  where f.kind = 'import_fixes'
    and f.status <> 'dismissed'
    and not r.exclude_from_fixtures
    and jsonb_typeof(c) = 'object'
    and not exists (
      select 1
      from public.parse_corrections as pc
      where pc.recipe_id = f.recipe_id
        and pc.never_export
        and pc.original_text = left(c ->> 'original_text', 300)
    );
