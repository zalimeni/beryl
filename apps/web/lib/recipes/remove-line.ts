import 'server-only';
import { buildIndex, buildIngredientRows } from './build-rows';
import { planLineRemoval, recipeToInput } from './line-removal';
import { getRecipe, loadCatalog } from './queries';
import { saveRecipe, type MutationResult } from './mutations';

/**
 * Remove one line from a recipe through the normal save (`saveRecipe`), the
 * same as deleting the line in the editor. The editor records no correction
 * for a line that is only removed, so this records none either. The save
 * does not count as a review. Returns the text from before, for Undo.
 */
export async function removeRecipeLine(
  recipeId: string,
  position: number,
  expectedText: string,
): Promise<MutationResult<{ undoText: string }>> {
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
  const saved = await saveIngredients(recipeId, found.recipe, plan.remaining);
  if (!saved.ok) return saved;
  return { ok: true, value: { undoText: plan.before } };
}

/** Put the ingredients text back, for Undo. Same save as the removal. */
export async function restoreRecipeLines(recipeId: string, text: string): Promise<MutationResult> {
  const found = await getRecipe(recipeId);
  if (!found) return { ok: false, message: 'That recipe was not found.' };
  return saveIngredients(recipeId, found.recipe, text);
}

async function saveIngredients(
  recipeId: string,
  recipe: Parameters<typeof recipeToInput>[0],
  text: string,
): Promise<MutationResult> {
  const index = buildIndex(await loadCatalog());
  const saved = await saveRecipe(
    recipeId,
    recipeToInput(recipe, text),
    buildIngredientRows(text, index),
    {
      reviewed: false,
    },
  );
  return saved.ok ? { ok: true, value: undefined } : saved;
}
