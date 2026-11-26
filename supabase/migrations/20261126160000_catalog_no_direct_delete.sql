-- Catalog entries are deleted only through functions (#416).
--
-- Admins and editors held table-level `delete` on canonical_ingredients,
-- with a row-level policy. The foreign keys from recipe lines,
-- preferences and grocery rows are `on delete set null`, so a crafted API
-- delete of a used entry succeeded and quietly unlinked them. The app
-- never deletes directly: `delete_unused_catalog_entry` and
-- `undo_import_run` do, both `security definer` and owned by postgres, so
-- they need neither the grant nor the policy.
--
-- service_role holds no table right (see 20261121190000_service_role_reach.sql),
-- so there is nothing to revoke from it.

drop policy canonical_ingredients_delete_admin_editor on public.canonical_ingredients;

revoke delete on table public.canonical_ingredients from authenticated;
