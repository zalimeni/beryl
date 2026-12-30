// The state of a background import as the pages show it. Pure.

import type { RunSource } from './format';

/** Runs listed under each section of the Import page. */
export const RECENT_LIMIT = 5;

/** A running row with no news for this long has stopped: its browser is gone. */
export const STALE_AFTER_MS = 3 * 60_000;

/** How often the Import page asks about a run another screen is making. */
export const WATCH_INTERVAL_MS = 5000;

export type RunState = 'running' | 'stopped' | 'done' | 'undone';

/** The progress columns of `import_runs`. */
export interface ProgressColumns {
  state: string | null;
  progress_at: string | null;
  undone_at: string | null;
}

/** A run with no progress (a link, a share, an old run) is done. */
export function runState(row: ProgressColumns, now: number): RunState {
  if (row.undone_at !== null) return 'undone';
  if (row.state === 'stopped') return 'stopped';
  if (row.state !== 'running') return 'done';
  const heard = Date.parse(row.progress_at ?? '');
  return now - heard < STALE_AFTER_MS ? 'running' : 'stopped';
}

/** One run as a section of the Import page lists it. */
export interface RecentRun {
  id: string;
  source: RunSource;
  /** A site host, or null. */
  label: string | null;
  /** The date, already written out. */
  when: string;
  /** The signed-in member started it, so they may carry it on. */
  mine: boolean;
  state: RunState;
  total: number | null;
  done: number | null;
  saved: number;
  /** Null when the run did not count them. */
  toFix: number | null;
  failed: number | null;
  fileSize: number | null;
}

/** The newest runs of each source. */
export type RecentRuns = Record<RunSource, RecentRun[]>;

/**
 * What this screen knows about a run that the server cannot: a run this tab
 * started, and is no longer running, stopped when the page was reloaded.
 */
export function asSeenHere(run: RecentRun, startedByThisTab: string | null): RecentRun {
  return run.state === 'running' && run.id === startedByThisTab
    ? { ...run, state: 'stopped' }
    : run;
}

/** The stopped run a section offers to carry on: only the newest, and only your own. */
export function runToCarryOn(runs: readonly RecentRun[]): RecentRun | null {
  const [newest] = runs;
  if (newest === undefined || !newest.mine || newest.state !== 'stopped') return null;
  if (newest.total === null || newest.done === null || newest.done >= newest.total) return null;
  return newest;
}

export function countsText(run: Pick<RecentRun, 'saved' | 'toFix' | 'failed'>): string {
  const parts = [`${run.saved} saved`];
  if (run.toFix !== null) parts.push(`${run.toFix} to fix`);
  if (run.failed !== null) parts.push(`${run.failed} failed`);
  return parts.join(', ');
}

export function stateText(run: Pick<RecentRun, 'state' | 'done' | 'total'>): string {
  const reached = run.done !== null && run.total !== null ? ` at ${run.done} of ${run.total}` : '';
  switch (run.state) {
    case 'running':
      return run.done !== null ? `Read ${run.done} of ${run.total}` : 'Running';
    case 'stopped':
      return `Stopped${reached}`;
    case 'undone':
      return 'Undone';
    case 'done':
      return 'Finished';
  }
}

/** The address of one run in the import log. */
export function logHref(runId: string): string {
  return `/import/log?show=${runId}#run-${runId}`;
}
