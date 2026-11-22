-- Revoke execute on set_updated_at() from the API roles (issue #317).
--
-- The Opus review of PR #315 found that set_updated_at() granted execute
-- to anon. It predates the rule in CLAUDE.md (rule 5) that each function
-- revokes execute from public and anon. It is a trigger function and security invoker, so a trigger
-- runs it as the role whose statement fired the trigger. Postgres checks
-- execute on a trigger function only when the trigger is created, which
-- migrations do as the owner, and not when the trigger fires. So no API
-- role needs the grant.
--
-- A check of production on 22 Nov found no other function in public with
-- anon or PUBLIC in its ACL.

revoke execute on function public.set_updated_at()
  from public, anon, authenticated, service_role;
