import 'server-only';
import { loadHouseholdTimeZone } from '../attention/queries';
import { formatDate } from '../attention/dates';
import { createRecipesClient } from '../recipes/db';
import type { RunSource } from './format';
import { RECENT_LIMIT, runState, type RecentRun } from './progress';

// The writes go through the definer functions of
// 20261230162900_import_run_progress.sql, which check the member and the run.
// Progress is a help, not part of the import: a failed write is logged by
// code and never stops the import.

export interface StartRun {
  runId: string;
  source: 'paprika' | 'instagram';
  total: number;
  done: number;
  fileSize: number | null;
  links: string[] | null;
}

/** Start a tracked run, or carry one on. False when the database refused. */
export async function startRun(run: StartRun): Promise<boolean> {
  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('start_import_run', {
    p_run_id: run.runId,
    p_source: run.source,
    p_total: run.total,
    p_done: run.done,
    // The generated types do not mark these as nullable.
    p_file_size: run.fileSize as number,
    p_links: run.links as string[],
  });
  if (error) console.error('start import run failed', { code: error.code });
  return !error;
}

export interface Progress {
  from: number;
  to: number;
  saved: number;
  toFix: number;
  failed: number;
}

/** Note how far a run got. Best effort: it never throws. */
export async function reportProgress(runId: string, progress: Progress): Promise<void> {
  try {
    const supabase = await createRecipesClient();
    const { error } = await supabase.rpc('report_import_progress', {
      p_run_id: runId,
      p_from: progress.from,
      p_to: progress.to,
      p_saved: progress.saved,
      p_check: progress.toFix,
      p_failed: progress.failed,
    });
    if (error) console.error('report import progress failed', { code: error.code });
  } catch {
    console.error('report import progress threw');
  }
}

export async function stopRun(runId: string): Promise<void> {
  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('stop_import_run', { p_run_id: runId });
  if (error) console.error('stop import run failed', { code: error.code });
}

/**
 * Claim a run for one step. False while an earlier step of it may still be
 * running. A failure to ask lets the step go ahead. Gives the way to end it.
 */
export async function claimStep(runId: string): Promise<{ free: boolean; end(): Promise<void> }> {
  const token = crypto.randomUUID();
  const none = async () => undefined;
  try {
    const supabase = await createRecipesClient();
    const { data, error } = await supabase.rpc('claim_import_step', {
      p_run_id: runId,
      p_token: token,
    });
    if (error) {
      console.error('claim import step failed', { code: error.code });
      return { free: true, end: none };
    }
    if (data === false) return { free: false, end: none };
    return {
      free: true,
      end: async () => {
        const released = await supabase.rpc('release_import_step', {
          p_run_id: runId,
          p_token: token,
        });
        if (released.error) {
          console.error('release import step failed', { code: released.error.code });
        }
      },
    };
  } catch {
    console.error('claim import step threw');
    return { free: true, end: none };
  }
}

/** The stored post links of the member's own unfinished run, or null. */
export async function pendingLinks(runId: string, userId: string): Promise<string[] | null> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('import_runs')
    .select('pending_links')
    .eq('id', runId)
    .eq('created_by', userId)
    .maybeSingle();
  if (error) throw new Error('load import links', { cause: error });
  return data?.pending_links ?? null;
}

async function loggedRecipes(runId: string): Promise<number> {
  const supabase = await createRecipesClient();
  const { count, error } = await supabase
    .from('import_run_recipes')
    .select('id', { count: 'exact', head: true })
    .eq('run_id', runId);
  if (error) throw new Error('count import run recipes', { cause: error });
  return count ?? 0;
}

async function recentOf(
  source: RunSource,
  userId: string,
  timeZone: string | null,
): Promise<RecentRun[]> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('import_runs')
    .select(
      'id, label, created_by, created_at, undone_at, state, total_count, done_count, saved_count, check_count, failed_count, file_size, progress_at',
    )
    .eq('source', source)
    .order('created_at', { ascending: false })
    .limit(RECENT_LIMIT);
  if (error) throw new Error('list recent import runs', { cause: error });
  const now = Date.now();
  return Promise.all(
    data.map(async (row) => ({
      id: row.id,
      source,
      label: row.label,
      when: formatDate(row.created_at, timeZone),
      mine: row.created_by === userId,
      state: runState(row, now),
      total: row.total_count,
      done: row.done_count,
      // A batch that stopped part way is logged but not counted.
      saved: Math.max(row.saved_count ?? 0, await loggedRecipes(row.id)),
      toFix: row.check_count,
      failed: row.failed_count,
      fileSize: row.file_size,
    })),
  );
}

export type RecentRuns = Record<RunSource, RecentRun[]>;

/** The newest runs of each source. Empty lists when they cannot be read: the importers still work. */
export async function listRecentRuns(userId: string): Promise<RecentRuns> {
  try {
    const timeZone = await loadHouseholdTimeZone();
    const [link, paprika, instagram, shared] = await Promise.all(
      (['link', 'paprika', 'instagram', 'shared'] as const).map((source) =>
        recentOf(source, userId, timeZone),
      ),
    );
    return { link: link!, paprika: paprika!, instagram: instagram!, shared: shared! };
  } catch {
    console.error('list recent imports failed');
    return { link: [], paprika: [], instagram: [], shared: [] };
  }
}
