-- Let the corrections export read the fixes people share from an import
-- (issue #470, part of #462).
--
-- "Share these fixes" stores a feedback row of kind import_fixes. Its payload
-- holds the recipe's parse corrections: the line text, the first reading, and
-- the fixed reading. The export turns those into tuning fixtures, the same
-- way it handles parse_corrections.
--
-- The export role cannot read feedback or recipes, and should not: feedback
-- holds notes, page paths, and who sent it. This view is the only way in. One
-- row per correction, with six keys of the correction, the UTC day the
-- correction was made, and the UTC day it was shared. No id, no sender, no
-- recipe, no note, no source text, no time of day.
--
-- A row appears only when all of these hold:
--   - the feedback is about a recipe (recipe_id is set);
--   - the feedback is not dismissed (dismissing it withdraws it);
--   - the recipe is not set to stay out of shared test data.
-- The payload is untrusted text, and the export checks every field again.
--
-- The view lives in its own schema, not in public, so the API does not list
-- it. It runs with its owner's rights, so row-level security on feedback and
-- recipes does not apply to it. That is intended: only fixture_export can
-- reach the schema, and the view's text is the whole boundary. The other
-- export view, fixture_export_lines, is a security_invoker view in public.

create schema fixture_export_api;

comment on schema fixture_export_api is
  'Objects for the fixture_export role only. Not exposed by the API.';

create view fixture_export_api.fixture_export_import_fixes as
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
    and jsonb_typeof(c) = 'object';

comment on view fixture_export_api.fixture_export_import_fixes is
  'One row per correction of non-dismissed import_fixes feedback about a recipe that allows shared test data: six keys, the UTC day of the correction, and the UTC day it was shared. No ids, no sender, no note. Runs with the owner rights. Readable only by the fixture_export role.';

revoke all on schema fixture_export_api from public;
grant usage on schema fixture_export_api to fixture_export;

revoke all on table fixture_export_api.fixture_export_import_fixes
  from public, anon, authenticated, service_role;
grant select on table fixture_export_api.fixture_export_import_fixes to fixture_export;
