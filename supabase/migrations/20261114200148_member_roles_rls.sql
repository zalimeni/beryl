-- Member roles and row-level security policies.
--
-- Adds household members with a role, the helper functions the policies
-- use, a guard that keeps at least one admin, a bootstrap function for the
-- first admin, and role-based policies on every table.
--
-- Authorization lives here, in the database. The web app checks roles only
-- to choose what to show.
--
-- No identity is hard-coded. The first admin claims the role with
-- public.claim_first_admin(), which works only while public.members is
-- empty. Public sign-up must be turned off in Supabase Auth settings, so
-- only people the owner creates or invites can sign in. See docs/auth.md.

-- ---------------------------------------------------------------------
-- Fix the mutable search_path on the shared trigger function
-- ---------------------------------------------------------------------

-- `now()` lives in pg_catalog, which is always searched, so an empty
-- search_path is safe here. `create or replace` keeps the existing
-- triggers attached.
create or replace function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
comment on function public.set_updated_at() is
  'Trigger function that stamps updated_at with the current time on update.';

-- ---------------------------------------------------------------------
-- Enum types
-- ---------------------------------------------------------------------

create type public.member_role as enum ('admin', 'editor', 'groceries');
comment on type public.member_role is
  'What a household member may do: admin (everything, including members), editor (recipes, plans, groceries), groceries (grocery list only).';

-- ---------------------------------------------------------------------
-- members
-- ---------------------------------------------------------------------

create table public.members (
  user_id uuid not null,
  role public.member_role not null,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint members_pkey primary key (user_id),
  constraint members_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint members_display_name_not_blank
    check (display_name is null or length(btrim(display_name)) > 0),
  constraint members_display_name_length
    check (char_length(display_name) <= 80)
);

comment on table public.members is
  'One row per person who may use the app, with their role. A signed-in user with no row here has no access.';
comment on column public.members.user_id is
  'The Supabase Auth user. Deleting the auth user deletes this row.';
comment on column public.members.role is
  'The member''s role. Policies read it on every statement, so a change takes effect at once.';
comment on column public.members.display_name is
  'Name shown in the app. Null when not set. At most 80 characters.';

create trigger members_set_updated_at
  before update on public.members
  for each row execute function public.set_updated_at();

-- Do not add `force row level security` to this table. The helper
-- functions below read it as the table owner, which bypasses RLS. Forcing
-- RLS would make the members policies call themselves.
alter table public.members enable row level security;

-- ---------------------------------------------------------------------
-- Helper: the caller's role
-- ---------------------------------------------------------------------

-- Security definer, so it reads members as the table owner and skips RLS.
-- That is what lets the members policies use it without recursion. It
-- returns only the caller's own role, so it reveals nothing else.
create function public.current_member_role()
returns public.member_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.members as m
  where m.user_id = (select auth.uid());
$$;
comment on function public.current_member_role() is
  'The calling user''s member role, or null when the caller is not a member or not signed in.';

revoke execute on function public.current_member_role() from public, anon, service_role;
grant execute on function public.current_member_role() to authenticated;

-- ---------------------------------------------------------------------
-- Guard: keep at least one admin
-- ---------------------------------------------------------------------

create function public.members_keep_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    -- Serialize admin removals so two concurrent demotions cannot both
    -- pass the check below.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext('public.members_keep_last_admin')
    );
    -- `for update` re-reads rows that a concurrent transaction changed,
    -- so the check sees committed demotions.
    perform 1
    from public.members as m
    where m.role = 'admin'
      and m.user_id <> old.user_id
    for update;
    if not found then
      raise exception 'cannot remove or demote the last admin'
        using hint = 'Make another member an admin first.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
comment on function public.members_keep_last_admin() is
  'Trigger function that blocks deleting or demoting the last remaining admin.';

-- Trigger functions cannot be called directly. Revoke anyway so no API
-- role holds execute on a security definer function it does not need.
revoke execute on function public.members_keep_last_admin()
  from public, anon, authenticated, service_role;

create trigger members_keep_last_admin
  before update of role or delete on public.members
  for each row execute function public.members_keep_last_admin();

-- ---------------------------------------------------------------------
-- Bootstrap: the first admin
-- ---------------------------------------------------------------------

create function public.claim_first_admin()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'sign in before claiming admin'
      using errcode = '42501';
  end if;

  if coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'anonymous users cannot claim admin'
      using errcode = '42501';
  end if;

  -- Check once without a lock, so repeated calls after bootstrap cannot
  -- block writes to members.
  if exists (select 1 from public.members) then
    raise exception 'this household already has members'
      using errcode = '42501',
            hint = 'Ask an admin to add you.';
  end if;

  -- Block concurrent inserts (and concurrent claims) until this
  -- transaction ends, then check again. Reads still work.
  lock table public.members in share row exclusive mode;

  if exists (select 1 from public.members) then
    raise exception 'this household already has members'
      using errcode = '42501',
            hint = 'Ask an admin to add you.';
  end if;

  insert into public.members (user_id, role) values (caller, 'admin');
end;
$$;
comment on function public.claim_first_admin() is
  'Makes the signed-in caller the first admin. Works only while members is empty; raises otherwise.';

revoke execute on function public.claim_first_admin() from public, anon, service_role;
grant execute on function public.claim_first_admin() to authenticated;

-- Lets the "no access" page offer the claim only when it can succeed.
-- It reveals one fact to signed-in users: whether members is empty.
create function public.can_claim_first_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
    and not exists (select 1 from public.members);
$$;
comment on function public.can_claim_first_admin() is
  'True when the signed-in caller could claim the first admin role now, that is, when members is empty.';

revoke execute on function public.can_claim_first_admin() from public, anon, service_role;
grant execute on function public.can_claim_first_admin() to authenticated;

-- ---------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------

-- Grant explicitly instead of relying on Supabase default privileges,
-- which grant everything (including truncate, which RLS does not cover)
-- and which Supabase is phasing out. Revoking from service_role too means
-- no API role keeps truncate, whatever the platform defaults were. anon gets
-- nothing. RLS policies then decide which rows authenticated users reach.
revoke all on table
  public.canonical_ingredients,
  public.ingredient_aliases,
  public.recipes,
  public.recipe_ingredients,
  public.members
from anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.canonical_ingredients,
  public.ingredient_aliases,
  public.recipes,
  public.recipe_ingredients
to authenticated;

-- Members: only the role and display name are writable. The key and the
-- timestamps are not, so a row cannot be moved to another user.
grant select, delete on table public.members to authenticated;
grant insert (user_id, role, display_name) on table public.members to authenticated;
grant update (role, display_name) on table public.members to authenticated;

-- The secret key maps to service_role, which bypasses RLS. Server code uses
-- it only to send invites.
grant select, insert, update, delete on table
  public.canonical_ingredients,
  public.ingredient_aliases,
  public.recipes,
  public.recipe_ingredients,
  public.members
to service_role;

-- ---------------------------------------------------------------------
-- Policies: recipe data (admin and editor)
-- ---------------------------------------------------------------------

-- The groceries role and non-members get no access to these tables.
-- `(select ...)` makes Postgres evaluate the function once per statement.

create policy recipes_select_admin_editor on public.recipes
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipes_insert_admin_editor on public.recipes
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipes_update_admin_editor on public.recipes
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipes_delete_admin_editor on public.recipes
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

create policy recipe_ingredients_select_admin_editor on public.recipe_ingredients
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipe_ingredients_insert_admin_editor on public.recipe_ingredients
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipe_ingredients_update_admin_editor on public.recipe_ingredients
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy recipe_ingredients_delete_admin_editor on public.recipe_ingredients
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

create policy canonical_ingredients_select_admin_editor on public.canonical_ingredients
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy canonical_ingredients_insert_admin_editor on public.canonical_ingredients
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy canonical_ingredients_update_admin_editor on public.canonical_ingredients
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy canonical_ingredients_delete_admin_editor on public.canonical_ingredients
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

create policy ingredient_aliases_select_admin_editor on public.ingredient_aliases
  for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));
create policy ingredient_aliases_insert_admin_editor on public.ingredient_aliases
  for insert to authenticated
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy ingredient_aliases_update_admin_editor on public.ingredient_aliases
  for update to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'))
  with check ((select public.current_member_role()) in ('admin', 'editor'));
create policy ingredient_aliases_delete_admin_editor on public.ingredient_aliases
  for delete to authenticated
  using ((select public.current_member_role()) in ('admin', 'editor'));

-- ---------------------------------------------------------------------
-- Policies: members (own row; admin manages all)
-- ---------------------------------------------------------------------

create policy members_select_own_or_admin on public.members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.current_member_role()) = 'admin'
  );
create policy members_insert_admin on public.members
  for insert to authenticated
  with check ((select public.current_member_role()) = 'admin');
create policy members_update_admin on public.members
  for update to authenticated
  using ((select public.current_member_role()) = 'admin')
  with check ((select public.current_member_role()) = 'admin');
create policy members_delete_admin on public.members
  for delete to authenticated
  using ((select public.current_member_role()) = 'admin');
