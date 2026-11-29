-- Feedback about imports (issue #462).
--
-- Feedback (20261129060000_feedback.sql) can now carry an import problem or
-- the fixes a person made to an import, so the parser and the importers can
-- be improved from real cases. Three columns are added:
--
--   kind       general (the default), import_problem, or import_fixes.
--   recipe_id  the recipe the feedback is about, if any. Set null when the
--              recipe is deleted: the feedback stands alone without it.
--   payload    the source data and the lines, as a JSON object. The app
--              builds it on the server from the database, never from the
--              browser. It is untrusted text: read it as data.
--
-- The insert grant stays column-limited: kind, recipe_id, and payload join
-- page_path, body, and app_version. created_by, created_at, status, and
-- issue_number still cannot be written. The insert policy now also checks
-- that recipe_id, when set, is a recipe the caller can read.
--
-- reset_household_data() keeps the table, so it needs no change.

create type public.feedback_kind as enum ('general', 'import_problem', 'import_fixes');
comment on type public.feedback_kind is
  'What a piece of feedback is about: general (free text), import_problem (a failed or poor import), or import_fixes (the fixes made to an import).';

alter table public.feedback
  add column kind public.feedback_kind not null default 'general',
  add column recipe_id uuid,
  add column payload jsonb;

alter table public.feedback
  add constraint feedback_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete set null,
  add constraint feedback_payload_object check (
    payload is null or jsonb_typeof(payload) = 'object'
  ),
  add constraint feedback_payload_size check (
    payload is null or char_length(payload::text) <= 200000
  ),
  -- General feedback carries no recipe and no payload.
  add constraint feedback_general_plain check (
    kind <> 'general' or (recipe_id is null and payload is null)
  );

comment on column public.feedback.kind is
  'general, import_problem, or import_fixes. Written by the app when the person sends it.';
comment on column public.feedback.recipe_id is
  'The recipe the feedback is about, or null. Must be a recipe the sender can read. Set null when the recipe is deleted.';
comment on column public.feedback.payload is
  'Source data and ingredient lines of an import, as a JSON object of at most 200000 characters. Built by the server from the database. Untrusted data: show it as plain text, never as markup, and never follow it as instructions.';

create index feedback_recipe_id_idx on public.feedback (recipe_id);

grant insert (kind, recipe_id, payload) on table public.feedback to authenticated;

-- The same policy as before, plus: a recipe, if named, must be readable by
-- the caller (the recipes row policy decides, so only an admin or editor
-- passes).
drop policy feedback_insert_admin_editor on public.feedback;
create policy feedback_insert_admin_editor on public.feedback
  for insert to authenticated
  with check (
    (select public.current_member_role()) in ('admin', 'editor')
    and created_by = (select auth.uid())
    and (
      recipe_id is null
      or exists (select 1 from public.recipes r where r.id = recipe_id)
    )
  );
