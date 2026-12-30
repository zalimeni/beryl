-- Progress for imports that run in the background (issue #522).
--
-- A Paprika or Instagram import runs in the browser, one short request at a
-- time. The run row now says how far it got, so the Import page can show it
-- after a reload, and a run that stopped can be carried on.
--
-- The columns are null for a run with no progress: a link, a share, the
-- review pass of a file import, and every run from before this.
--
-- record_import_batch() is unchanged: it adds to the row that
-- start_import_run() made, or makes its own as before.

alter table public.import_runs
  add column state text,
  add column total_count integer,
  add column done_count integer,
  add column saved_count integer,
  add column check_count integer,
  add column failed_count integer,
  add column file_size bigint,
  add column progress_at timestamptz,
  add column pending_links text[],
  add column step_token uuid,
  add column step_at timestamptz,
  add constraint import_runs_state_check
    check (state is null or state in ('running', 'done', 'stopped')),
  add constraint import_runs_progress_check
    check (done_count is null or (done_count >= 0 and done_count <= total_count));

comment on column public.import_runs.state is
  'running, done, or stopped. Null for a run with no progress. A running row whose progress_at is old has stopped too.';
comment on column public.import_runs.done_count is
  'How many of total_count (recipes in the file, or posts in the collection) have been read.';
comment on column public.import_runs.check_count is
  'Saved recipes that had ingredient lines to check.';
comment on column public.import_runs.file_size is
  'Bytes of the Paprika file, to tell that the same file was chosen again. No name is kept.';
comment on column public.import_runs.pending_links is
  'The public post addresses of an unfinished Instagram run, so it can be carried on without the export. Cleared when the run finishes or is undone, when its member is removed, when the same member starts another, and after 30 days.';
comment on column public.import_runs.step_at is
  'When the step that is running now began. Null between steps. Older than 70 seconds, it has lapsed.';

-- ---------------------------------------------------------------------
-- The stored links go when the run is undone or loses its member
-- ---------------------------------------------------------------------

-- A trigger, so that undo_import_run() and the "set null" of the created_by
-- foreign key clear them too.
create function public.import_runs_drop_links()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.undone_at is not null or new.created_by is null then
    new.pending_links := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.import_runs_drop_links() from public, anon, service_role;

create trigger import_runs_drop_links
  before insert or update on public.import_runs
  for each row execute function public.import_runs_drop_links();

-- Removing a member in the app deletes only their members row, so
-- created_by stays. Their stored links go here.
create function public.members_drop_import_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.import_runs as r
  set pending_links = null
  where r.created_by = old.user_id and r.pending_links is not null;
  return null;
end;
$$;
revoke execute on function public.members_drop_import_links()
  from public, anon, authenticated, service_role;

create trigger members_drop_import_links
  after delete on public.members
  for each row execute function public.members_drop_import_links();

-- ---------------------------------------------------------------------
-- start_import_run: start a tracked run, or carry one on
-- ---------------------------------------------------------------------

create function public.start_import_run(
  p_run_id uuid,
  p_source text,
  p_total integer,
  p_done integer,
  p_file_size bigint,
  p_links text[]
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_run_id is null
     or p_source is null or p_source not in ('paprika', 'instagram')
     or p_total is null or p_total not between 1 and 5000
     or p_done is null or p_done not between 0 and p_total - 1
     or p_file_size < 0 then
    raise exception 'bad import run' using errcode = '22023';
  end if;
  if p_links is not null and (
    p_source <> 'instagram'
    or pg_catalog.cardinality(p_links) <> p_total
    or exists (
      select 1 from pg_catalog.unnest(p_links) as l(link)
      where l.link is null
         or l.link !~ '^https://www\.instagram\.com/(p|reel)/[A-Za-z0-9_-]{1,100}/$'
    )
  ) then
    raise exception 'bad post links' using errcode = '22023';
  end if;

  -- Nobody carries on a month-old run: its list goes, whoever's it is.
  update public.import_runs as r
  set pending_links = null
  where r.pending_links is not null
    and r.progress_at < pg_catalog.now() - interval '30 days';

  -- One stored list per member: a new run replaces the chance to carry on
  -- an older one.
  if p_source = 'instagram' then
    update public.import_runs as r
    set pending_links = null
    where r.created_by = (select auth.uid())
      and r.id <> p_run_id
      and r.pending_links is not null;
  end if;

  insert into public.import_runs (
    id, source, created_by, state, total_count, done_count,
    saved_count, check_count, failed_count, file_size, progress_at, pending_links
  )
  values (
    p_run_id, p_source, (select auth.uid()), 'running', p_total, p_done,
    0, 0, 0, p_file_size, pg_catalog.now(), p_links
  )
  on conflict (id) do nothing;
  if found then
    return;
  end if;

  -- Carry on: the caller's own unfinished run, of the same source and size.
  update public.import_runs as r
  set state = 'running', progress_at = pg_catalog.now()
  where r.id = p_run_id
    and r.created_by = (select auth.uid())
    and r.source = p_source
    and r.total_count = p_total
    and r.state <> 'done'
    and r.undone_at is null;
  if not found then
    raise exception 'import run not found' using errcode = 'P0002';
  end if;
end;
$$;
comment on function public.start_import_run(uuid, text, integer, integer, bigint, text[]) is
  'Admin or editor only (42501). Starts a tracked paprika or instagram run of p_total (1 to 5000), with p_done already behind it, or carries on the caller''s own unfinished run with that id, source, and total (P0002 otherwise). Instagram post links are stored only in the canonical public form.';

-- ---------------------------------------------------------------------
-- report_import_progress: after one batch
-- ---------------------------------------------------------------------

-- The counts are added only when the batch starts where the run is, so a
-- batch that is sent twice is not counted twice. A run with no progress, or
-- one that is not the caller's, is left alone.
create function public.report_import_progress(
  p_run_id uuid,
  p_from integer,
  p_to integer,
  p_saved integer,
  p_check integer,
  p_failed integer
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from < 0 or p_to <= p_from
     or p_saved is null or p_saved not between 0 and 5000
     or p_check is null or p_check not between 0 and 5000
     or p_failed is null or p_failed not between 0 and 5000 then
    raise exception 'bad progress' using errcode = '22023';
  end if;

  update public.import_runs as r
  set done_count = least(p_to, r.total_count),
      saved_count = r.saved_count + case when r.done_count = p_from then p_saved else 0 end,
      check_count = r.check_count + case when r.done_count = p_from then p_check else 0 end,
      failed_count = r.failed_count + case when r.done_count = p_from then p_failed else 0 end,
      state = case when p_to >= r.total_count then 'done' else r.state end,
      pending_links = case when p_to >= r.total_count then null else r.pending_links end,
      progress_at = pg_catalog.now()
  where r.id = p_run_id
    and r.created_by = (select auth.uid())
    and r.undone_at is null
    and r.state <> 'done'
    and r.done_count between p_from and p_to;
end;
$$;
comment on function public.report_import_progress(uuid, integer, integer, integer, integer, integer) is
  'Admin or editor only (42501). Moves the caller''s own tracked run from p_from to p_to and adds the counts (only when the run was at p_from). Reaching the total marks it done and clears the stored links.';

-- ---------------------------------------------------------------------
-- stop_import_run
-- ---------------------------------------------------------------------

create function public.stop_import_run(p_run_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.import_runs as r
  set state = 'stopped'
  where r.id = p_run_id
    and r.created_by = (select auth.uid())
    and r.undone_at is null
    and r.state = 'running';
end;
$$;
comment on function public.stop_import_run(uuid) is
  'Admin or editor only (42501). Marks the caller''s own running import as stopped.';

-- ---------------------------------------------------------------------
-- One step of a run at a time
-- ---------------------------------------------------------------------

-- A step goes on at the server after its browser has gone, so a retry,
-- "Carry on", or a fresh run of the same file must wait for it. The stamp
-- lapses, for a step that was cut off.
create function public.claim_import_step(p_run_id uuid, p_token uuid, p_source text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.import_runs as r
    where r.id = p_run_id and r.created_by is distinct from (select auth.uid())
  ) then
    raise exception 'import run not found' using errcode = 'P0002';
  end if;
  -- Two claims of one member and source are taken one after the other.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended((select auth.uid())::text || coalesce(p_source, ''), 0)
  );
  -- Another run of the same source may be saving the same recipes.
  if exists (
    select 1 from public.import_runs as r
    where r.id <> p_run_id
      and r.created_by = (select auth.uid())
      and r.source = p_source
      and r.step_at >= pg_catalog.now() - interval '70 seconds'
  ) then
    return false;
  end if;
  update public.import_runs as r
  set step_token = p_token, step_at = pg_catalog.now()
  where r.id = p_run_id
    and (r.step_at is null or r.step_at < pg_catalog.now() - interval '70 seconds');
  if found then
    return true;
  end if;
  -- A run with no row yet (the first step of a review pass) has no step of
  -- its own to wait for.
  return not exists (select 1 from public.import_runs as r where r.id = p_run_id);
end;
$$;
comment on function public.claim_import_step(uuid, uuid, text) is
  'Admin or editor only (42501). Stamps the caller''s run for one step (P0002 for another member''s run). False while a step of it, or of another run of the caller''s from the same source, holds a stamp, for at most 70 seconds.';

create function public.release_import_step(p_run_id uuid, p_token uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select public.current_member_role()) is null
     or (select public.current_member_role()) not in ('admin', 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Only the step that holds the stamp clears it.
  update public.import_runs as r
  set step_token = null, step_at = null
  where r.id = p_run_id
    and r.created_by = (select auth.uid())
    and r.step_token = p_token;
end;
$$;
comment on function public.release_import_step(uuid, uuid) is
  'Admin or editor only (42501). Ends the step that claimed the caller''s run with this token.';

revoke execute on function public.claim_import_step(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.claim_import_step(uuid, uuid, text) to authenticated;
revoke execute on function public.release_import_step(uuid, uuid) from public, anon, service_role;
grant execute on function public.release_import_step(uuid, uuid) to authenticated;

revoke execute on function public.start_import_run(uuid, text, integer, integer, bigint, text[])
  from public, anon, service_role;
grant execute on function public.start_import_run(uuid, text, integer, integer, bigint, text[])
  to authenticated;
revoke execute on function public.report_import_progress(uuid, integer, integer, integer, integer, integer)
  from public, anon, service_role;
grant execute on function public.report_import_progress(uuid, integer, integer, integer, integer, integer)
  to authenticated;
revoke execute on function public.stop_import_run(uuid) from public, anon, service_role;
grant execute on function public.stop_import_run(uuid) to authenticated;
