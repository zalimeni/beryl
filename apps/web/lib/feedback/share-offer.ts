import 'server-only';
import { createRecipesClient } from '../recipes/db';

/**
 * Before a fix: the recipe of the line when the line is flagged, else null.
 * Only fixing a flagged line can finish a recipe's To fix items. A failed
 * lookup is logged by code and gives null, so a fix is never blocked by it.
 */
export async function recipeOfFlaggedLine(lineId: string): Promise<string | null> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('recipe_id, needs_review')
    .eq('id', lineId)
    .maybeSingle();
  if (error) {
    console.error('load line for share offer failed', { code: error.code });
    return null;
  }
  return data?.needs_review ? data.recipe_id : null;
}

/**
 * After a fix: true when the recipe has no flagged line and no open To fix
 * item left, and may be shared (it is not set to stay out of test data).
 */
export async function nothingLeftToFix(recipeId: string): Promise<boolean> {
  const supabase = await createRecipesClient();
  const [lines, items, recipe] = await Promise.all([
    supabase
      .from('recipe_ingredients')
      .select('id', { count: 'exact', head: true })
      .eq('recipe_id', recipeId)
      .eq('needs_review', true),
    supabase
      .from('attention_items')
      .select('id', { count: 'exact', head: true })
      .eq('recipe_id', recipeId)
      .is('resolved_at', null),
    supabase.from('recipes').select('exclude_from_fixtures').eq('id', recipeId).maybeSingle(),
  ]);
  if (lines.error || items.error || recipe.error) {
    console.error('check share offer failed');
    return false;
  }
  return lines.count === 0 && items.count === 0 && recipe.data?.exclude_from_fixtures === false;
}

/**
 * After a fix, given the recipe from `recipeOfFlaggedLine`: the recipe id when
 * the prompt should be offered, else undefined.
 */
export async function shareOfferFor(flaggedRecipeId: string | null): Promise<string | undefined> {
  if (flaggedRecipeId === null) return undefined;
  return (await nothingLeftToFix(flaggedRecipeId)) ? flaggedRecipeId : undefined;
}
