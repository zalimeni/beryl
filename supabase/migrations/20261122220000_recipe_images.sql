-- Recipe pictures (issue #325).
--
-- A recipe may have one picture. The file lives in a private Storage
-- bucket and the recipe row keeps only its path. This migration adds:
--
-- 1. recipes.image_path, a nullable path that must start with the
--    recipe's own id, so a row can never point at another recipe's file.
-- 2. recipe_list.image_path, as the last column, for the list's thumbnail.
-- 3. The private bucket recipe-images, limited to 5 MiB and to the three
--    image types the import accepts.
-- 4. Row-level security policies on storage.objects for that bucket.
--
-- Access:
--
-- - anon: nothing. No policy names anon, and the bucket is not public.
-- - authenticated with role admin or editor (public.current_member_role()):
--   read, add, and delete files in the bucket.
-- - authenticated with any other role, and a signed-in non-member: nothing.
-- - service_role bypasses row-level security, as on every table. Nothing
--   in Beryl uses it for this bucket today.
-- - There is no update policy. A file name holds a hash of its content,
--   so a picture is never overwritten, only added and deleted.
--
-- The app serves a picture with a short-lived signed URL, made on the
-- server by a signed-in member. The browser never loads the source site's
-- image address.
--
-- Deleting a recipe does not delete its file here. Deleting a row in
-- storage.objects by SQL leaves the stored bytes behind, so the app
-- removes the files through the Storage API. See docs/recipes.md.
--
-- No function is created, so there are no function grants to state. The
-- recipes table already grants update on every column to authenticated.

-- ---------------------------------------------------------------------
-- 1. The column
-- ---------------------------------------------------------------------

alter table public.recipes
  add column image_path text;

alter table public.recipes
  add constraint recipes_image_path_shape check (
    image_path is null
    or (
      char_length(image_path) <= 120
      and image_path ~ ('^' || id::text || '/[0-9a-f]{16,64}\.(webp|jpg|png)$')
    )
  );

comment on column public.recipes.image_path is
  'Path of the recipe picture in the private recipe-images bucket: <recipe id>/<content hash>.<ext>. Null when the recipe has no picture. The list thumbnail sits beside it with -thumb before the extension.';

-- ---------------------------------------------------------------------
-- 2. The list view
-- ---------------------------------------------------------------------

-- The view of 20261122020000_recipe_courses.sql with image_path added as
-- the last column, so create or replace view keeps the existing columns.
-- The view stays security_invoker, so row-level security applies.

create or replace view public.recipe_list
with (security_invoker = true) as
  select
    rec.id,
    rec.title,
    rec.status,
    rec.role,
    rec.rating,
    rec.active_minutes,
    rec.unattended_minutes,
    rec.reviewed_at,
    rec.updated_at,
    exists (
      select 1
      from public.lines_to_fix as l
      where l.recipe_id = rec.id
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
    rec.image_path
  from public.recipes as rec;

comment on view public.recipe_list is
  'One row per recipe with the columns the recipe list shows. Subject to the same row-level security as the tables it reads.';
comment on column public.recipe_list.needs_review is
  'True when the recipe has at least one line in lines_to_fix: a flagged line that is not a new wording. The same rule as the Import badge.';
comment on column public.recipe_list.search_text is
  'Lowercase title, source name, notes, and ingredient lines, joined by spaces. For search only.';
comment on column public.recipe_list.tags is
  'The recipe''s tags. The list filters with tags @> array[tag].';
comment on column public.recipe_list.courses is
  'The recipe''s courses. The list filters with courses @> array[course].';
comment on column public.recipe_list.image_path is
  'Path of the recipe picture in the recipe-images bucket, or null. The list shows the thumbnail beside it.';

-- The grants are stated again so this file stands alone. anon gets nothing.
revoke all on table public.recipe_list from anon, authenticated, service_role;
grant select on table public.recipe_list to authenticated;

-- ---------------------------------------------------------------------
-- 3. The bucket
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'recipe-images',
  'recipe-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------
-- 4. Policies on storage.objects
-- ---------------------------------------------------------------------

-- Row-level security is already on for storage.objects on a Supabase
-- project. The policies below add access for one bucket only, and only
-- for the roles that may edit recipes. Each names the bucket, so a policy
-- here never reaches another bucket.

create policy recipe_images_select_admin_editor on storage.objects
  for select to authenticated
  using (
    bucket_id = 'recipe-images'
    and (select public.current_member_role()) in ('admin', 'editor')
  );

create policy recipe_images_insert_admin_editor on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'recipe-images'
    and (select public.current_member_role()) in ('admin', 'editor')
  );

create policy recipe_images_delete_admin_editor on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'recipe-images'
    and (select public.current_member_role()) in ('admin', 'editor')
  );
