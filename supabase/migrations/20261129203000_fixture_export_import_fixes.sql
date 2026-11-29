-- Let the corrections export read the fixes people share from an import
-- (issue #470, part of #462).
--
-- "Share these fixes" stores a feedback row of kind import_fixes. Its payload
-- holds the recipe's parse corrections: the line text, the first reading, and
-- the fixed reading. The export turns those into tuning fixtures, the same
-- way it handles parse_corrections.
--
-- The export role cannot read feedback, and should not: the table holds
-- notes, page paths, and who sent it. This view is the only way in. It shows
-- two things: the `corrections` array of the payload and the UTC date. No
-- id, no sender, no recipe, no note, no source text.
--
-- The view runs with its owner's rights, so row-level security on feedback
-- does not apply to it. That is intended: only fixture_export is granted it.
-- The payload is untrusted text, and the export checks every field.

create view public.fixture_export_import_fixes as
  select
    f.payload -> 'corrections' as corrections,
    (f.created_at at time zone 'UTC')::date as day
  from public.feedback as f
  where f.kind = 'import_fixes'
    and f.payload is not null;

comment on view public.fixture_export_import_fixes is
  'The corrections array and the UTC date of import_fixes feedback. No ids, no sender, no note. Readable only by the fixture_export role.';

revoke all on table public.fixture_export_import_fixes from public, anon, authenticated;
grant select on table public.fixture_export_import_fixes to fixture_export;
