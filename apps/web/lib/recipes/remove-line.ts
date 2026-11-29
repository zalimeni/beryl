import 'server-only';
import { buildIndex, buildIngredientRows } from './build-rows';
import type { LineOverride } from './buy-as-overrides';
import {
  overridesAfterUndo,
  planLineRemoval,
  recipeToInput,
  type RemovedLine,
} from './line-removal';
import { getRecipe, loadCatalog } from './queries';
import { saveRecipe, type MutationResult } from './mutations';

/**
 * Remove one line from a recipe through the normal save (`saveRecipe`), the
 * same as deleting the line in the editor. The editor records no correction
 * for a line that is only removed, so this records none either. The save
 * does not count as a review. Returns the text from before, and the removed
 * line with its own kind, for Undo.
 *
 * The save sends `buyAs` for every line that stays, so each keeps its own
 * kind. Without that, removing the first of two identical lines would hand
 * its kind to the second.
 */
export async function removeRecipeLine(
  recipeId: string,
  position: number,
  expectedText: string,
): Promise<MutationResult<{ undoText: string; removed: RemovedLine }>> {
  const found = await getRecipe(recipeId);
  if (!found) return { ok: false, message: 'That recipe was not found.' };
  const plan = planLineRemoval(found.ingredients, position, expectedText);
  if (!plan.ok) {
    return {
      ok: false,
      message:
        plan.reason === 'changed'
          ? 'That line has changed. Reload the page and try again.'
          : 'That line was not found. It may already be gone.',
    };
  }
  const saved = await saveIngredients(recipeId, found.recipe, plan.remaining, plan.overrides);
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: {
      undoText: plan.before,
      removed: { position, originalText: expectedText, buyAs: plan.removedBuyAs },
    },
  };
}

/**
 * Put the ingredients text back, for Undo. Same save as the removal. With
 * `removed` (the line the removal took out) the removed line gets its own
 * kind back, and the other lines keep theirs. Without it nothing is sent
 * and every line keeps what it has.
 */
export async function restoreRecipeLines(
  recipeId: string,
  text: string,
  removed?: RemovedLine,
): Promise<MutationResult> {
  const found = await getRecipe(recipeId);
  if (!found) return { ok: false, message: 'That recipe was not found.' };
  const overrides = removed ? overridesAfterUndo(found.ingredients, removed) : undefined;
  return saveIngredients(recipeId, found.recipe, text, overrides);
}

async function saveIngredients(
  recipeId: string,
  recipe: Parameters<typeof recipeToInput>[0],
  text: string,
  overrides?: readonly LineOverride[],
): Promise<MutationResult> {
  const index = buildIndex(await loadCatalog());
  const rows =
    overrides === undefined
      ? buildIngredientRows(text, index)
      : buildIngredientRows(text, index, overrides);
  const saved = await saveRecipe(recipeId, recipeToInput(recipe, text), rows, {
    reviewed: false,
  });
  return saved.ok ? { ok: true, value: undefined } : saved;
}
