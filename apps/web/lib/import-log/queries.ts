import 'server-only';
import { createRecipesClient, describeDbError } from '../recipes/db';
import type { RunSource, RunSummary } from './format';

/** Runs shown on the log page, newest first. */
export const LOG_LIMIT = 50;

/** What undo of a run would do, from `import_run_preview`. */
export interface UndoPreview {
  source: RunSource;
  undone_at: string | null;
  delete: number;
  changed: { id: string; title: string; reason: string }[];
  replaced: number;
  plan_entries: number;
  cooked_meals: number;
  ingredients: number;
}

function asPreview(value: unknown): UndoPreview | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Partial<UndoPreview>;
  const numbers = [v.delete, v.replaced, v.plan_entries, v.cooked_meals, v.ingredients];
  if (!numbers.every((n) => typeof n === 'number') || !Array.isArray(v.changed)) return null;
  return value as UndoPreview;
}

/** The newest runs, with counts from the log rows and the names of who ran them. */
export async function listRuns(currentUserId: string): Promise<RunSummary[]> {
  const supabase = await createRecipesClient();
  const runs = await supabase
    .from('import_runs')
    .select(
      'id, source, label, created_by, created_at, undone_at, removed_count, kept_count, removed_ingredients',
    )
    .order('created_at', { ascending: false })
    .limit(LOG_LIMIT);
  if (runs.error) throw new Error('list import runs', { cause: runs.error });
  if (runs.data.length === 0) return [];

  const links = await supabase
    .from('import_run_recipes')
    .select('run_id, kind, recipe_id')
    .in(
      'run_id',
      runs.data.map((run) => run.id),
    );
  if (links.error) throw new Error('list import run recipes', { cause: links.error });

  // Admins read every member. Others read only themselves, so a name may be unknown.
  const members = await supabase.from('members').select('user_id, display_name');
  const names = new Map<string, string>();
  for (const member of members.data ?? []) {
    if (member.display_name) names.set(member.user_id, member.display_name);
  }

  return runs.data.map((run) => {
    const own = links.data.filter((link) => link.run_id === run.id);
    const created = own.filter((link) => link.kind === 'created');
    return {
      id: run.id,
      source: run.source as RunSource,
      label: run.label,
      createdAt: run.created_at,
      who:
        run.created_by === currentUserId
          ? 'You'
          : run.created_by === null
            ? null
            : (names.get(run.created_by) ?? null),
      created: created.length,
      createdLeft: created.filter((link) => link.recipe_id !== null).length,
      replaced: own.filter((link) => link.kind === 'replaced').length,
      undoneAt: run.undone_at,
      removedCount: run.removed_count,
      keptCount: run.kept_count,
      removedIngredients: run.removed_ingredients,
    };
  });
}

export type PreviewResult =
  | { ok: true; value: UndoPreview }
  | { ok: false; message: string };

/** The confirm step's numbers. `include` are changed recipes the person ticked. */
export async function previewUndo(
  runId: string,
  include: readonly string[] = [],
): Promise<PreviewResult> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase.rpc('import_run_preview', {
    p_run_id: runId,
    p_include: [...include],
  });
  if (error) {
    return {
      ok: false,
      message:
        error.code === 'P0002'
          ? 'That import was not found.'
          : describeDbError(error, 'import_run_preview'),
    };
  }
  const preview = asPreview(data);
  if (preview === null) {
    console.error('import_run_preview returned an unexpected shape');
    return { ok: false, message: 'Something went wrong. Try again.' };
  }
  return { ok: true, value: preview };
}
