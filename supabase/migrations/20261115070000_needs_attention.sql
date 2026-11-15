-- The needs-attention list.
--
-- Problems should be visible but quiet. Two kinds of problem feed the list:
--
-- 1. Ingredient lines that the parser or matcher was unsure about. These
--    already live in recipe_ingredients (needs_review), so the list reads
--    them from there and never copies them.
-- 2. Everything else: a failed import, an incomplete capture, a grocery item
--    that could not be mapped. These go in attention_items, with their
--    source details, so nothing fails silently.
--
-- This migration also adds the function that fixes a flagged line in one
-- step, and a one-row view of the counts for the navigation badge.
--
-- Only admins and editors may read or write any of it. The groceries role,
-- signed-in non-members, and anon get nothing. See docs/needs-attention.md.

-- ---------------------------------------------------------------------
-- Enum: attention_kind
-- ---------------------------------------------------------------------

create type public.attention_kind as enum (
  'import_failed',
  'capture_incomplete',
  'grocery_unmapped',
  'other'
);
comment on type public.attention_kind is
  'What sort of problem an attention item reports: a recipe import that failed, a capture that is missing something, a grocery item that could not be mapped, or anything else.';

-- ---------------------------------------------------------------------
-- attention_items
-- ---------------------------------------------------------------------

create table public.attention_items (
  id uuid not null default gen_random_uuid(),
  kind public.attention_kind not null,
  summary text not null,
  detail jsonb not null default '{}'::jsonb,
  recipe_id uuid,
  resolved_at timestamptz,
  resolved_by uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attention_items_pkey primary key (id),
  constraint attention_items_recipe_id_fkey
    foreign key (recipe_id) references public.recipes (id) on delete cascade,
  constraint attention_items_resolved_by_fkey
    foreign key (resolved_by) references auth.users (id) on delete set null,
  constraint attention_items_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null,
  constraint attention_items_summary_not_blank
    check (summary ~ '\S'),
  constraint attention_items_summary_length
    check (char_length(summary) <= 300),
  constraint attention_items_detail_object
    check (jsonb_typeof(detail) = 'object'),
  constraint attention_items_resolved_by_needs_resolved_at
    check (resolved_by is null or resolved_at is not null)
);

comment on table public.attention_items is
  'Problems that need a person to look, other than flagged ingredient lines (those stay in recipe_ingredients). An item is open until resolved_at is set. Resolved items stay for reference.';
comment on column public.attention_items.id is
  'Primary key.';
comment on column public.attention_items.kind is
  'What sort of problem this is. Shown in plain words in the app.';
comment on column public.attention_items.summary is
  'One short sentence in plain words. Not blank, at most 300 characters.';
comment on column public.attention_items.detail is
  'Source details for reference, as a JSON object. For example the original text, a link, or a batch id. Never required, and the app shows unknown keys as plain text.';
comment on column public.attention_items.recipe_id is
  'Recipe the problem is about. Null when it is about no recipe. The item is deleted with the recipe.';
comment on column public.attention_items.resolved_at is
  'When a person resolved the item. Null while the item is open.';
comment on column public.attention_items.resolved_by is
  'Auth user who resolved the item. Null while open, or when the user is deleted. Only set together with resolved_at.';
comment on column public.attention_items.created_by is
  'Auth user who added the item. Defaults to the caller. Null when a server job added it, or when the user is deleted.';
comment on column public.attention_items.created_at is
  'When the row was created.';
comment on column public.attention_items.updated_at is
  'When the row was last changed. Set by a trigger.';

-- Open items are the ones the app lists and counts.
create index attention_items_open_idx
  on public.attention_items (created_at desc)
  where resolved_at is null;
create index attention_items_recipe_id_idx
  on public.attention_items (recipe_id);

create trigger attention_items_set_updated_at
  before update on public.attention_items
  for each row execute function public.set_updated_at();

alter table public.attention_items enable row level security;

-- ---------------------------------------------------------------------
-- resolve_ingredient_line
-- ---------------------------------------------------------------------

-- Fixing a flagged line has two parts: point the line at a canonical
-- ingredient, and optionally remember the wording as an alias so the next
-- recipe with the same wording matches by itself. They must succeed or fail
-- together, so they run in one function.
--
-- It is `security invoker`: it runs as the caller, so row-level security
-- applies as it would to direct writes. A line that does not exist, or that
-- row-level security hides, matches no row and raises "ingredient line not
-- found". So a role without access cannot tell the two cases apart.
create function public.resolve_ingredient_line(
  line_id uuid,
  new_canonical_id uuid,
  add_alias text default null
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  cleaned_alias text := nullif(pg_catalog.btrim(pg_catalog.lower(add_alias)), '');
begin
  if new_canonical_id is null then
    raise exception 'an ingredient is required'
      using errcode = '22023';
  end if;

  update public.recipe_ingredients as ri
  set canonical_ingredient_id = new_canonical_id,
      needs_review = false
  where ri.id = line_id;

  if not found then
    raise exception 'ingredient line not found'
      using errcode = 'P0002';
  end if;

  -- An alias that already exists is left alone, whichever ingredient it
  -- points to. The line is fixed either way.
  if cleaned_alias is not null then
    insert into public.ingredient_aliases (canonical_ingredient_id, alias)
    values (new_canonical_id, cleaned_alias)
    on conflict do nothing;
  end if;
end;
$$;

comment on function public.resolve_ingredient_line(uuid, uuid, text) is
  'Points an ingredient line at a canonical ingredient and clears its needs_review flag. When add_alias is not blank, also adds it (trimmed, lowercase) as an alias of that ingredient, unless the alias already exists. Runs as the caller, so row-level security applies. Raises "ingredient line not found" when no visible line has that id.';

revoke execute on function public.resolve_ingredient_line(uuid, uuid, text)
  from public, anon, service_role;
grant execute on function public.resolve_ingredient_line(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- View: attention_summary
-- ---------------------------------------------------------------------

-- One row of counts for the navigation badge. security_invoker makes the
-- view run with the caller's rights, so row-level security still applies:
-- a role with no access sees zeros, never another person's data.
create view public.attention_summary
with (security_invoker = true) as
  select
    (select count(distinct ri.recipe_id)
       from public.recipe_ingredients as ri
       where ri.needs_review)::integer as recipes_with_flagged_lines,
    (select count(*)
       from public.recipe_ingredients as ri
       where ri.needs_review)::integer as flagged_lines,
    (select count(*)
       from public.attention_items as ai
       where ai.resolved_at is null)::integer as open_items;

comment on view public.attention_summary is
  'One row of counts: recipes that have at least one flagged ingredient line, the number of flagged lines, and the number of open attention items. Subject to the same row-level security as the tables it reads.';
comment on column public.attention_summary.recipes_with_flagged_lines is
  'Number of recipes with at least one ingredient line where needs_review is true.';
comment on column public.attention_summary.flagged_lines is
  'Number of ingredient lines where needs_review is true.';
comment on column public.attention_summary.open_items is
  'Number of attention items that are not resolved.';

-- ---------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------

-- Explicit grants, as in the preferences migration. Revoking from service_role
-- too means no API role keeps truncate. anon gets nothing.
revoke all on table public.attention_items, public.attention_summary
  from anon, authenticated, service_role;

-- Signed-in users cannot write id, created_by, or the timestamps: created_by
-- always records the caller (its default), and updated_at is set by the
-- trigger. An item starts open, so insert leaves out the resolved columns.
-- The kind is chosen when the item is added and does not change.
grant select, delete on table public.attention_items to authenticated;
grant insert (kind, summary, detail, recipe_id)
  on table public.attention_items to authenticated;
grant update (summary, detail, recipe_id, resolved_at, resolved_by)
  on table public.attention_items to authenticated;

-- The secret key maps to service_role, which bypasses RLS. Server jobs such
-- as an import or a grocery sync use it to report a problem.
grant select, insert, update, delete on table public.attention_items to service_role;

grant select on table public.attention_summary to authenticated;

-- ---------------------------------------------------------------------
-- Policies (admin and editor)
-- ---------------------------------------------------------------------

-- The groceries role and non-members get no access. `(select ...)` makes
-- Postgres evaluate the function once per statement.

create policy attention_items_select_admin_editor on public.attention_items
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy attention_items_insert_admin_editor on public.attention_items
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy attention_items_update_admin_editor on public.attention_items
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy attention_items_delete_admin_editor on public.attention_items
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
