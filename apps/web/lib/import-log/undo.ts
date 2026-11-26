import 'server-only';
import { createRecipesClient, describeDbError } from '../recipes/db';
import { removeRecipeImages } from '../recipes/images/storage';

export interface UndoResult {
  removed: number;
  kept: number;
  ingredientsRemoved: number;
}

export type UndoOutcome =
  | { ok: true; value: UndoResult }
  | { ok: false; message: string };

function isResult(value: unknown): value is {
  removed: string[];
  kept: number;
  ingredients_removed: number;
} {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    Array.isArray(v.removed) &&
    typeof v.kept === 'number' &&
    typeof v.ingredients_removed === 'number'
  );
}

/**
 * Undo one run, in one database transaction (`undo_import_run`). `include`
 * lists changed recipes the person ticked to remove too. The picture files of
 * the removed recipes are deleted after the rows are gone, as for any recipe
 * delete. If that step fails the recipes are still gone and a leftover file
 * stays private.
 */
export async function undoRun(runId: string, include: readonly string[]): Promise<UndoOutcome> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase.rpc('undo_import_run', {
    p_run_id: runId,
    p_include: [...include],
  });
  if (error) {
    return {
      ok: false,
      message:
        error.code === 'P0002'
          ? 'That import was not found.'
          : describeDbError(error, 'undo_import_run'),
    };
  }
  if (!isResult(data)) {
    console.error('undo_import_run returned an unexpected shape');
    return { ok: false, message: 'Something went wrong. Try again.' };
  }
  for (const id of data.removed) {
    try {
      await removeRecipeImages(supabase, id);
    } catch {
      console.error('remove recipe images threw');
    }
  }
  return {
    ok: true,
    value: {
      removed: data.removed.length,
      kept: data.kept,
      ingredientsRemoved: data.ingredients_removed,
    },
  };
}
