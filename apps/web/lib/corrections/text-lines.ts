import 'server-only';
import { parseIngredientLine } from '@beryl/core';
import { describe, type Outcome } from '../attention/mutations';
import { createRecipesClient } from '../recipes/db';
import { toJson } from '../supabase/args';
import { buildCorrectionContext } from './context';
import { loadLine } from './record';

/**
 * "Not an ingredient": keep the line as plain text on the recipe, and leave
 * it out of groceries, To fix, and the catalog. One database call
 * (`mark_lines_not_ingredient`), which accepts only a line that is in To fix,
 * or, with `onlyToFix` false (the Fix line sheet), any ingredient line.
 * Nothing is deleted, and `makeLineIngredient` undoes it. The same call
 * records a `reported_wrong` correction, which keeps the line's text.
 */
export async function markNotIngredient(
  lineId: string,
  options: { onlyToFix?: boolean } = {},
): Promise<Outcome> {
  const loaded = await loadLine(lineId);
  if (!loaded.ok) return { ok: false, message: describe(loaded.error, 'load line') };
  if (!loaded.line) {
    return { ok: false, message: 'That line was not found. It may have been changed or deleted.' };
  }
  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('mark_lines_not_ingredient', {
    line_ids: [lineId],
    corrections: toJson([buildCorrectionContext(loaded.line)]),
    only_to_fix: options.onlyToFix ?? true,
  });
  if (error) return { ok: false, message: describe(error, 'mark line as text') };
  return { ok: true, value: undefined };
}

/**
 * "Make it an ingredient": the undo. The line goes back to To fix, so a
 * person reads it again. The item is what the parser reads from the line's
 * text, as the Fix line sheet stores it.
 */
export async function makeLineIngredient(lineId: string): Promise<Outcome> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('original_text')
    .eq('id', lineId)
    .eq('kind', 'text')
    .maybeSingle();
  if (error) return { ok: false, message: describe(error, 'load text line') };
  if (!data) {
    return { ok: false, message: 'That line was not found. It may have been changed or deleted.' };
  }
  const { error: failed } = await supabase.rpc('make_line_ingredient', {
    line_id: lineId,
    line_item: parseIngredientLine(data.original_text).item ?? '',
  });
  if (failed) return { ok: false, message: describe(failed, 'make line an ingredient') };
  return { ok: true, value: undefined };
}

/** The ids of a recipe's text lines. Throws on a database error. */
export async function loadTextLineIds(recipeId: string): Promise<Set<string>> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('id')
    .eq('recipe_id', recipeId)
    .eq('kind', 'text');
  if (error) throw new Error('load text lines', { cause: error });
  return new Set(data.map((row) => row.id));
}
