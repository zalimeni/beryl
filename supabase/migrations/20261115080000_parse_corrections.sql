-- Record parsing corrections.
--
-- Every fix a person makes to a parsed ingredient line is a test case for the
-- parser. Before this migration the fix changed the data and the knowledge was
-- lost. This migration adds:
--
-- 1. parse_corrections: an append-only log of what the parser read, what the
--    person corrected it to, and which parser version made the first reading.
-- 2. recipes.exclude_from_fixtures: a per-recipe switch that keeps a recipe's
--    lines out of shared test data.
-- 3. fix_ingredient_line() and record_line_correction(): the two ways the app
--    writes a correction. Each runs in one transaction with the line change.
-- 4. fixture_export_lines: a view for a later export step. Nothing reads it
--    yet, and no API role may select from it.
--
-- Only admins and editors may read or write corrections. The groceries role,
-- signed-in non-members, and anon get nothing. See docs/corrections.md.

-- ---------------------------------------------------------------------
-- Enum: correction_kind
-- ---------------------------------------------------------------------

create type public.correction_kind as enum (
  'confirmed_right',
  'fixed_reading',
  'matched_ingredient',
  'new_ingredient',
  'reported_wrong',
  'line_edited'
);
comment on type public.correction_kind is
  'What a person did to a parsed line: confirmed_right (a flag was a false alarm), fixed_reading (fields corrected by hand), matched_ingredient, new_ingredient, reported_wrong (an unflagged line is wrong), or line_edited (the text itself was rewritten).';

-- ---------------------------------------------------------------------
-- recipes.exclude_from_fixtures
-- ---------------------------------------------------------------------

alter table public.recipes
  add column exclude_from_fixtures boolean not null default false;
comment on column public.recipes.exclude_from_fixtures is
  'When true, this recipe''s lines never leave the database as shared test data. Corrections of its lines are not exportable. Off by default.';

-- ---------------------------------------------------------------------
-- parse_corrections
-- ---------------------------------------------------------------------

create table public.parse_corrections (
  id uuid not null default gen_random_uuid(),
  recipe_id uuid,
  recipe_ingredient_id uuid,
  original_text text not null,
  parser_version text not null,
  parsed jsonb not null,
  corrected jsonb,
  kind public.correction_kind not null,
  flag_reasons text[] not null default '{}',
  exportable boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint parse_corrections_pkey primary key (id),
  constraint parse_corrections_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete set null,
  constraint parse_corrections_recipe_ingredient_id_fkey
    foreign key (recipe_ingredient_id) references public.recipe_ingredients (id)
    on delete set null,
  constraint parse_corrections_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint parse_corrections_original_text_not_blank
    check (original_text ~ '\S'),
  constraint parse_corrections_original_text_length
    check (char_length(original_text) <= 300),
  constraint parse_corrections_parser_version_not_blank
    check (parser_version ~ '\S'),
  constraint parse_corrections_parser_version_length
    check (char_length(parser_version) <= 40),
  constraint parse_corrections_parsed_object
    check (jsonb_typeof(parsed) = 'object'),
  constraint parse_corrections_parsed_size
    check (char_length(parsed::text) <= 4000),
  constraint parse_corrections_corrected_object
    check (corrected is null or jsonb_typeof(corrected) = 'object'),
  constraint parse_corrections_corrected_size
    check (corrected is null or char_length(corrected::text) <= 4000),
  -- A report says only that the reading is wrong, so it has no corrected
  -- reading. Every other kind that fixes or confirms a line has one.
  constraint parse_corrections_corrected_by_kind
    check (
      case kind
        when 'reported_wrong' then corrected is null
        when 'line_edited' then true
        else corrected is not null
      end
    ),
  constraint parse_corrections_flag_reasons_size
    check (cardinality(flag_reasons) <= 20)
);

comment on table public.parse_corrections is
  'Append-only log of corrections people made to parsed ingredient lines. Each row is a test case for the parser. API roles can read and add rows, never change or delete them.';
comment on column public.parse_corrections.id is
  'Primary key.';
comment on column public.parse_corrections.recipe_id is
  'Recipe the line belonged to. Null when the recipe was deleted. The record stands alone without it.';
comment on column public.parse_corrections.recipe_ingredient_id is
  'The line, when it still exists. Best effort: lines are replaced on every recipe save, which sets this to null. The record stands alone without it.';
comment on column public.parse_corrections.original_text is
  'The line as written, copied from the line itself by a trigger on insert. Never taken from the client. At most 300 characters.';
comment on column public.parse_corrections.parser_version is
  'PARSER_VERSION of @beryl/core when the line was read. Says which parser made the first reading.';
comment on column public.parse_corrections.parsed is
  'What the parser read, as a JSON object: quantity, quantityMax, unit, item, note, packageSize, flagReasons.';
comment on column public.parse_corrections.corrected is
  'The corrected reading, as a JSON object: quantity, quantityMax, unit, note, and the canonical ingredient NAME in "ingredient" (never its id). Null for reported_wrong.';
comment on column public.parse_corrections.kind is
  'What the person did. See the correction_kind type.';
comment on column public.parse_corrections.flag_reasons is
  'The flag reason codes the line had at the time. Empty for an unflagged line.';
comment on column public.parse_corrections.exportable is
  'True when the recipe did not have exclude_from_fixtures on. Set by a trigger on insert and kept in step by a trigger on recipes. It stays as it is when the recipe is deleted. Only exportable rows appear in fixture_export_lines.';
comment on column public.parse_corrections.created_by is
  'Auth user who made the correction. Always the caller. Null when a server job added it, or when the user is deleted.';
comment on column public.parse_corrections.created_at is
  'When the correction was made.';

create index parse_corrections_created_at_idx
  on public.parse_corrections (created_at);
create index parse_corrections_kind_idx
  on public.parse_corrections (kind);
-- These two serve the foreign keys and the exportable trigger on recipes.
create index parse_corrections_recipe_id_idx
  on public.parse_corrections (recipe_id);
create index parse_corrections_recipe_ingredient_id_idx
  on public.parse_corrections (recipe_ingredient_id);

alter table public.parse_corrections enable row level security;

-- ---------------------------------------------------------------------
-- Trigger: copy the line's own facts on insert
-- ---------------------------------------------------------------------

-- A client must not choose the original text, the recipe, or whether the row
-- is exportable. This trigger takes all three from the line and its recipe,
-- whatever the insert said. It runs as the function owner, so it reads the
-- line even where row-level security would hide it. Who may insert is decided
-- by the insert policy, not here.
--
-- A correction must name a line that exists. A row with no line could carry
-- any text and could not be checked against the recipe's privacy switch.
create function public.parse_corrections_before_insert()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  line record;
begin
  select ri.recipe_id, ri.original_text, not rec.exclude_from_fixtures as is_exportable
  into line
  from public.recipe_ingredients as ri
  join public.recipes as rec on rec.id = ri.recipe_id
  where ri.id = new.recipe_ingredient_id;

  if not found then
    raise exception 'ingredient line not found'
      using errcode = 'P0002';
  end if;

  new.recipe_id := line.recipe_id;
  new.original_text := pg_catalog.left(line.original_text, 300);
  new.exportable := line.is_exportable;
  return new;
end;
$$;

comment on function public.parse_corrections_before_insert() is
  'Trigger function. Copies original_text (cut to 300 characters) and recipe_id from the line, and sets exportable from the recipe''s exclude_from_fixtures, so a client cannot choose them. Raises "ingredient line not found" when the line does not exist.';

revoke execute on function public.parse_corrections_before_insert()
  from public, anon, authenticated, service_role;

create trigger parse_corrections_before_insert
  before insert on public.parse_corrections
  for each row execute function public.parse_corrections_before_insert();

-- ---------------------------------------------------------------------
-- Trigger: keep exportable in step with the recipe's privacy switch
-- ---------------------------------------------------------------------

-- A correction whose recipe was deleted has no recipe to check, so the flag
-- is stored on the correction itself. Turning the switch on hides every
-- correction of that recipe, past and future. Turning it off shows them
-- again. Deleting the recipe changes nothing: the stored value stays.
--
-- It runs as the function owner, because API roles have no update right on
-- parse_corrections.
create function public.recipes_sync_corrections_exportable()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.parse_corrections as pc
  set exportable = not new.exclude_from_fixtures
  where pc.recipe_id = new.id;
  return null;
end;
$$;

comment on function public.recipes_sync_corrections_exportable() is
  'Trigger function. When a recipe''s exclude_from_fixtures changes, sets exportable on every correction of that recipe to match.';

revoke execute on function public.recipes_sync_corrections_exportable()
  from public, anon, authenticated, service_role;

create trigger recipes_sync_corrections_exportable
  after update of exclude_from_fixtures on public.recipes
  for each row
  when (old.exclude_from_fixtures is distinct from new.exclude_from_fixtures)
  execute function public.recipes_sync_corrections_exportable();

-- ---------------------------------------------------------------------
-- record_line_correction
-- ---------------------------------------------------------------------

-- Records one correction for a line. The original text and the recipe come
-- from the line (the insert trigger sees to that). The corrected reading is
-- built from the line as it is now, with the canonical ingredient's NAME, so
-- call this after the change it records. A caller may pass its own corrected
-- object instead, but the app never does.
--
-- Two kinds also change the flag, so the record and the flag move together:
-- reported_wrong sets needs_review, and confirmed_right clears it.
--
-- It is `security invoker`, so row-level security applies. A line that does
-- not exist, or that row-level security hides, raises "ingredient line not
-- found", so a role without access cannot tell the two cases apart.
create function public.record_line_correction(
  line_id uuid,
  kind public.correction_kind,
  parsed jsonb,
  corrected jsonb,
  parser_version text,
  flag_reasons text[]
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  line record;
  reading jsonb;
begin
  if kind is null then
    raise exception 'a kind is required'
      using errcode = '22023';
  end if;
  if parsed is null or pg_catalog.jsonb_typeof(parsed) <> 'object' then
    raise exception 'parsed must be a json object'
      using errcode = '22023';
  end if;
  if corrected is not null and pg_catalog.jsonb_typeof(corrected) <> 'object' then
    raise exception 'corrected must be a json object'
      using errcode = '22023';
  end if;

  select ri.quantity, ri.quantity_max, ri.unit, ri.note, ci.name as ingredient
  into line
  from public.recipe_ingredients as ri
  left join public.canonical_ingredients as ci on ci.id = ri.canonical_ingredient_id
  where ri.id = line_id;

  if not found then
    raise exception 'ingredient line not found'
      using errcode = 'P0002';
  end if;

  reading := case
    when kind in ('reported_wrong', 'line_edited') then null
    when corrected is not null then corrected
    else pg_catalog.jsonb_build_object(
      'quantity', line.quantity,
      'quantityMax', line.quantity_max,
      'unit', line.unit,
      'note', line.note,
      'ingredient', line.ingredient
    )
  end;

  insert into public.parse_corrections (
    recipe_ingredient_id, parser_version, parsed, corrected, kind, flag_reasons
  )
  values (
    line_id, parser_version, parsed, reading, kind, coalesce(flag_reasons, '{}')
  );

  if kind = 'reported_wrong' then
    update public.recipe_ingredients as ri
    set needs_review = true
    where ri.id = line_id;
  elsif kind = 'confirmed_right' then
    update public.recipe_ingredients as ri
    set needs_review = false
    where ri.id = line_id;
  end if;
end;
$$;

comment on function public.record_line_correction(uuid, public.correction_kind, jsonb, jsonb, text, text[]) is
  'Adds one parse_corrections row for a line. original_text and recipe_id come from the line. When corrected is null, it is built from the line as it is now (quantity, quantityMax, unit, note, and the ingredient name); it is always null for reported_wrong and line_edited. reported_wrong also sets needs_review, and confirmed_right clears it. Runs as the caller, so row-level security applies. Raises "ingredient line not found" when no visible line has that id.';

revoke execute on function public.record_line_correction(uuid, public.correction_kind, jsonb, jsonb, text, text[])
  from public, anon, service_role;
grant execute on function public.record_line_correction(uuid, public.correction_kind, jsonb, jsonb, text, text[])
  to authenticated;

-- ---------------------------------------------------------------------
-- fix_ingredient_line
-- ---------------------------------------------------------------------

-- Corrects a line by hand. It updates the read fields, clears the flag, and
-- records the correction, all in one function call, so they succeed or fail
-- together. A check constraint that rejects the new values rolls back the
-- whole call, and nothing is recorded.
--
-- `reading` holds the new values. Only the keys it has are changed. A key set
-- to JSON null clears the field. Allowed keys: quantity (number),
-- quantity_max (number), unit (text), note (text), canonical_ingredient_id
-- (uuid text). Other keys are ignored.
--
-- `correction` holds what the app knows about the first reading: parsed
-- (object), parser_version (text), and flag_reasons (array of text). The
-- original text and the corrected reading are not taken from it.
create function public.fix_ingredient_line(
  line_id uuid,
  reading jsonb,
  correction jsonb
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  reasons text[];
begin
  if reading is null or pg_catalog.jsonb_typeof(reading) <> 'object' then
    raise exception 'reading must be a json object'
      using errcode = '22023';
  end if;
  if correction is null or pg_catalog.jsonb_typeof(correction) <> 'object' then
    raise exception 'correction must be a json object'
      using errcode = '22023';
  end if;

  -- Check the types first, so a wrong type gives a plain message instead of
  -- a cast error.
  if reading ? 'quantity'
     and pg_catalog.jsonb_typeof(reading -> 'quantity') not in ('number', 'null') then
    raise exception 'quantity must be a number or null' using errcode = '22023';
  end if;
  if reading ? 'quantity_max'
     and pg_catalog.jsonb_typeof(reading -> 'quantity_max') not in ('number', 'null') then
    raise exception 'quantity_max must be a number or null' using errcode = '22023';
  end if;
  if reading ? 'unit'
     and pg_catalog.jsonb_typeof(reading -> 'unit') not in ('string', 'null') then
    raise exception 'unit must be text or null' using errcode = '22023';
  end if;
  if reading ? 'note'
     and pg_catalog.jsonb_typeof(reading -> 'note') not in ('string', 'null') then
    raise exception 'note must be text or null' using errcode = '22023';
  end if;
  if reading ? 'canonical_ingredient_id'
     and pg_catalog.jsonb_typeof(reading -> 'canonical_ingredient_id') not in ('string', 'null') then
    raise exception 'canonical_ingredient_id must be a uuid or null' using errcode = '22023';
  end if;
  if char_length(reading ->> 'unit') > 40 then
    raise exception 'unit is too long' using errcode = '22023';
  end if;
  if char_length(reading ->> 'note') > 300 then
    raise exception 'note is too long' using errcode = '22023';
  end if;

  if pg_catalog.jsonb_typeof(correction -> 'parsed') is distinct from 'object' then
    raise exception 'correction.parsed must be a json object' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(correction -> 'parser_version') is distinct from 'string' then
    raise exception 'correction.parser_version must be text' using errcode = '22023';
  end if;
  if correction ? 'flag_reasons' and (
       pg_catalog.jsonb_typeof(correction -> 'flag_reasons') <> 'array'
       or exists (
         select 1
         from pg_catalog.jsonb_array_elements(correction -> 'flag_reasons') as r(reason)
         where pg_catalog.jsonb_typeof(r.reason) <> 'string'
       )
     ) then
    raise exception 'correction.flag_reasons must be an array of text' using errcode = '22023';
  end if;
  select coalesce(pg_catalog.array_agg(r.reason order by r.ordinal), '{}')
  into reasons
  from pg_catalog.jsonb_array_elements_text(
    coalesce(correction -> 'flag_reasons', '[]'::jsonb)
  ) with ordinality as r(reason, ordinal);

  update public.recipe_ingredients as ri
  set quantity = case when reading ? 'quantity'
        then (reading ->> 'quantity')::numeric else ri.quantity end,
      quantity_max = case when reading ? 'quantity_max'
        then (reading ->> 'quantity_max')::numeric else ri.quantity_max end,
      unit = case when reading ? 'unit'
        then reading ->> 'unit' else ri.unit end,
      note = case when reading ? 'note'
        then reading ->> 'note' else ri.note end,
      canonical_ingredient_id = case when reading ? 'canonical_ingredient_id'
        then (reading ->> 'canonical_ingredient_id')::uuid else ri.canonical_ingredient_id end,
      needs_review = false
  where ri.id = line_id;

  if not found then
    raise exception 'ingredient line not found'
      using errcode = 'P0002';
  end if;

  perform public.record_line_correction(
    line_id,
    'fixed_reading',
    correction -> 'parsed',
    null,
    correction ->> 'parser_version',
    reasons
  );
end;
$$;

comment on function public.fix_ingredient_line(uuid, jsonb, jsonb) is
  'Corrects a line by hand in one transaction: updates quantity, quantity_max, unit, note, and canonical_ingredient_id from the keys present in reading, clears needs_review, and records a fixed_reading correction. The original text comes from the line and the corrected reading is built from the updated line. Runs as the caller, so row-level security and the check constraints apply. Raises "ingredient line not found" when no visible line has that id. A failed update records nothing.';

revoke execute on function public.fix_ingredient_line(uuid, jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.fix_ingredient_line(uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- save_recipe: read exclude_from_fixtures
-- ---------------------------------------------------------------------

-- A new version of the function, with the same signature. It reads one more
-- optional key, exclude_from_fixtures. An absent key leaves the stored value
-- as it is on update, and means false on insert. Everything else is as in
-- 20261115020512_save_recipe.sql.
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
    rating smallint,
    reviewed boolean,
    exclude_from_fixtures boolean
  );

  if fields.id is null then
    insert into public.recipes (
      title, source_name, source_url, servings, steps, notes,
      active_minutes, unattended_minutes, role, status, rating, reviewed_at,
      exclude_from_fixtures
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
      fields.rating,
      case when coalesce(fields.reviewed, false) then pg_catalog.now() end,
      coalesce(fields.exclude_from_fixtures, false)
    )
    returning id into saved_id;
  else
    -- Every field is written. A missing key clears the field, except role,
    -- status, steps, and exclude_from_fixtures, which keep their current
    -- value (steps: or an empty list), and reviewed_at, which changes only
    -- when "reviewed" is true.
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
        rating = fields.rating,
        reviewed_at = case
          when coalesce(fields.reviewed, false) then pg_catalog.now()
          else rec.reviewed_at
        end,
        exclude_from_fixtures = coalesce(fields.exclude_from_fixtures, rec.exclude_from_fixtures)
    where rec.id = fields.id
    returning rec.id into saved_id;

    -- No row means the id does not exist, or row-level security hides it.
    if not found then
      raise exception 'recipe not found'
        using errcode = 'P0002';
    end if;
  end if;

  delete from public.recipe_ingredients as ri
  where ri.recipe_id = saved_id;

  -- A missing "position" falls back to the line's place in the array.
  insert into public.recipe_ingredients (
    recipe_id, "position", section, original_text, quantity, quantity_max,
    unit, canonical_ingredient_id, note, needs_review
  )
  select
    saved_id,
    coalesce(i."position", (i.ordinal - 1)::integer),
    i.section,
    i.original_text,
    i.quantity,
    i.quantity_max,
    i.unit,
    i.canonical_ingredient_id,
    i.note,
    coalesce(i.needs_review, false)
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
      needs_review boolean
    )
  ) with ordinality as i(
    "position", section, original_text, quantity, quantity_max,
    unit, canonical_ingredient_id, note, needs_review, ordinal
  )
  order by i.ordinal;

  return saved_id;
end;
$$;

comment on function public.save_recipe(jsonb, jsonb) is
  'Creates a recipe (no "id" key) or updates one (with "id"), then replaces its ingredient lines with the given array, all in one transaction. The optional key exclude_from_fixtures sets the privacy switch: absent means unchanged on update and false on insert. Runs as the caller, so row-level security applies. Raises "recipe not found" when an update matches no visible row. Returns the recipe id.';

revoke execute on function public.save_recipe(jsonb, jsonb)
  from public, anon, service_role;
grant execute on function public.save_recipe(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- View: fixture_export_lines
-- ---------------------------------------------------------------------

-- What a later export step may copy out of the database. It holds the line
-- text and the readings only: no ids, no person, no recipe, no title. It
-- keeps only exportable rows, so a recipe with exclude_from_fixtures on, and
-- every correction whose privacy cannot be checked, stays out. The date is
-- in UTC and has no time, so it says little about when anyone cooked.
--
-- No API role may select from it yet. A later issue adds a dedicated export
-- login. security_invoker makes the view use the reader's rights on
-- parse_corrections, so row-level security still applies to that login.
create view public.fixture_export_lines
with (security_invoker = true) as
  select
    pc.original_text,
    pc.parsed,
    pc.corrected,
    pc.kind,
    pc.parser_version,
    pc.flag_reasons,
    (pc.created_at at time zone 'UTC')::date as created_on
  from public.parse_corrections as pc
  where pc.exportable;

comment on view public.fixture_export_lines is
  'Corrections that may be shared as test data: the line text, the readings, the kind, the parser version, the flag reasons, and the UTC date. No ids, no person, no recipe. Only exportable rows. No API role can select from it yet.';
comment on column public.fixture_export_lines.original_text is
  'The line as written.';
comment on column public.fixture_export_lines.parsed is
  'What the parser read.';
comment on column public.fixture_export_lines.corrected is
  'The corrected reading. Null for reported_wrong.';
comment on column public.fixture_export_lines.kind is
  'What the person did.';
comment on column public.fixture_export_lines.parser_version is
  'Parser version that made the first reading.';
comment on column public.fixture_export_lines.flag_reasons is
  'Flag reason codes at the time.';
comment on column public.fixture_export_lines.created_on is
  'UTC date of the correction. No time of day.';

-- ---------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------

-- Explicit grants, as in the needs-attention migration. Revoking from
-- service_role too means no API role keeps truncate. anon gets nothing.
revoke all on table public.parse_corrections, public.fixture_export_lines
  from anon, authenticated, service_role;

-- Signed-in users can read and add rows, never change or delete them. They
-- cannot write id, created_by, created_at, or exportable. They cannot write
-- original_text or recipe_id either: the insert trigger copies those from the
-- line. The functions above insert as the caller, so they use these grants.
grant select on table public.parse_corrections to authenticated;
grant insert (recipe_ingredient_id, parser_version, parsed, corrected, kind, flag_reasons)
  on table public.parse_corrections to authenticated;

-- The secret key maps to service_role, which bypasses RLS. A server job may
-- read, add, and (for housekeeping) delete rows, but never update or truncate.
grant select, insert, delete on table public.parse_corrections to service_role;

-- fixture_export_lines: no grant to any API role in this migration.

-- The recipes table already grants update on every column to authenticated,
-- so the new exclude_from_fixtures column needs no new grant.

-- ---------------------------------------------------------------------
-- Policies (admin and editor)
-- ---------------------------------------------------------------------

-- The groceries role and non-members get no access. No update or delete
-- policy exists, so the log is append-only for API roles.
-- `(select ...)` makes Postgres evaluate the function once per statement.

create policy parse_corrections_select_admin_editor on public.parse_corrections
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy parse_corrections_insert_admin_editor on public.parse_corrections
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
