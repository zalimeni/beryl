import 'server-only';
import { createRecipesClient, type DbError } from '../recipes/db';
import { toJson } from '../supabase/args';
import { buildCorrectionContext, type LineForCorrection } from './context';

/**
 * The kinds of correction the app records with `record_line_correction`
 * alone. Matches go through `match_ingredient_line`, fixes through
 * `fix_ingredient_line`, and line edits through `save_recipe_recording_edits`.
 */
export type RecordedKind = 'confirmed_right' | 'reported_wrong';

export type LoadedLine =
  | { readonly ok: true; readonly line: LineForCorrection | null }
  | { readonly ok: false; readonly error: DbError };

/** Load what the first reading depends on. Null when no visible line has the id. */
export async function loadLine(lineId: string): Promise<LoadedLine> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('original_text, needs_review, canonical_ingredient_id, item')
    .eq('id', lineId)
    .maybeSingle();
  if (error) return { ok: false, error };
  return { ok: true, line: data };
}

/**
 * Record a correction through `record_line_correction`. The first reading is
 * built here from the line's stored text and the current parser. The database
 * builds the corrected reading from the line as it is now, so call this after
 * the change it records. `confirmed_right` also clears the flag and
 * `reported_wrong` sets it, in the same transaction as the record.
 *
 * `line` must be the line as it was before the change. Returns null on
 * success, or the database error.
 */
export async function recordCorrection(
  lineId: string,
  kind: RecordedKind,
  line: LineForCorrection,
): Promise<DbError | null> {
  const context = buildCorrectionContext(line);
  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('record_line_correction', {
    line_id: lineId,
    kind,
    parsed: toJson(context.parsed),
    corrected: null,
    parser_version: context.parser_version,
    flag_reasons: context.flag_reasons,
  });
  return error;
}
