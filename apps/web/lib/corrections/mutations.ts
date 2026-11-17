import 'server-only';
import { describe, type Outcome } from '../attention/mutations';
import { createRecipesClient } from '../recipes/db';
import { toJson } from '../supabase/args';
import { buildCorrectionContext } from './context';
import { loadLine, recordCorrection } from './record';
import { toReadingJson, type FixReadingInput } from './fix-reading';

/**
 * Correct a line by hand and record it, in one database call
 * (`fix_ingredient_line`). The line, the flag, and the record change together
 * or not at all. The first reading is built here from the line's stored text,
 * never from the form.
 */
export async function fixLine(
  lineId: string,
  input: FixReadingInput,
  canonicalIngredientId: string | null,
): Promise<Outcome> {
  const loaded = await loadLine(lineId);
  if (!loaded.ok) return { ok: false, message: describe(loaded.error, 'load line') };
  if (!loaded.line) {
    return { ok: false, message: 'That line was not found. It may have been changed or deleted.' };
  }

  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('fix_ingredient_line', {
    line_id: lineId,
    reading: toReadingJson(input, canonicalIngredientId),
    correction: toJson(buildCorrectionContext(loaded.line)),
  });
  if (error) return { ok: false, message: describe(error, 'fix ingredient line') };
  return { ok: true, value: undefined };
}

/**
 * "Report wrong reading": a person says an unflagged line is wrong. Records
 * `reported_wrong` and flags the line, in one transaction.
 */
export async function reportWrongLine(lineId: string): Promise<Outcome> {
  const loaded = await loadLine(lineId);
  if (!loaded.ok) return { ok: false, message: describe(loaded.error, 'load line') };
  if (!loaded.line) {
    return { ok: false, message: 'That line was not found. It may have been changed or deleted.' };
  }
  if (loaded.line.needs_review) {
    return { ok: false, message: 'That line is already marked to check.' };
  }
  const error = await recordCorrection(lineId, 'reported_wrong', loaded.line);
  if (error) return { ok: false, message: describe(error, 'report wrong reading') };
  return { ok: true, value: undefined };
}
