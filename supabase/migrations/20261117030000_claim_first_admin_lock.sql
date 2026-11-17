-- Make claim_first_admin() safe at any isolation level.
--
-- The function locks public.members and then checks again that it is
-- empty. That second check only sees a claim that committed while this
-- caller waited for the lock if the check takes a new snapshot. READ
-- COMMITTED takes one per statement. REPEATABLE READ and SERIALIZABLE
-- keep the snapshot from the first statement of the transaction, which
-- was taken before the lock, so two callers at the same moment could
-- both become admin.
--
-- PostgREST runs every request at READ COMMITTED, so the API cannot hit
-- this today. A role or database default_transaction_isolation setting,
-- or a call over a direct connection, could.
--
-- The fix refuses the claim unless the transaction is READ COMMITTED.
-- The check sits just before the lock, after the unlocked check, so a
-- caller at any level still gets the plain "already has members" answer
-- once the household exists. Refusing is always safe; only the insert
-- needs a fresh snapshot.
--
-- An advisory lock would not help: under REPEATABLE READ the snapshot is
-- taken when the calling statement starts, before any lock inside the
-- function. A one-row claim table would also work, but it adds a table
-- and changes the rule from "while members is empty" to "once ever".
--
-- can_claim_first_admin() only reads, so it stays as it is.

create or replace function public.claim_first_admin()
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

  -- The check after the lock needs a snapshot taken after the lock, which
  -- only READ COMMITTED gives. See the header of this migration.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'claim admin at the read committed isolation level'
      using errcode = '0A000',
            hint = 'Run the claim in a read committed transaction.';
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
  'Makes the signed-in caller the first admin. Works only while members is empty and only at read committed; raises otherwise.';

-- create or replace keeps the existing grants. Set them again so this
-- migration states them on its own.
revoke execute on function public.claim_first_admin() from public, anon, service_role;
grant execute on function public.claim_first_admin() to authenticated;
