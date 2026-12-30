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
  'The public post addresses of an unfinished Instagram run, so it can be carried on without the export. Cleared when the run finishes and when the same member starts another.';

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
     or p_done is null or p_done not between 0 and p_total - 1 then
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
  if p_from is null or p_to is null or p_from < 0 or p_to < p_from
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
    and r.state = 'running';
end;
$$;
comment on function public.stop_import_run(uuid) is
  'Admin or editor only (42501). Marks the caller''s own running import as stopped.';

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
