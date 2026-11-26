import 'server-only';
import { createRecipesClient } from '../recipes/db';
import { isUuid } from '../recipes/queries';
import { checkedSource } from './check';
import type { SourceInput } from './kinds';

/**
 * Keep the source of a recipe that an import saved, with `save_recipe_source`.
 * A second call for the same recipe replaces the row. Best effort: the recipe
 * is saved already, so a failure is logged by code and never changes what the
 * person sees. It never throws, and never logs the content.
 */
export async function saveRecipeSource(recipeId: string, input: SourceInput): Promise<void> {
  const source = checkedSource(input);
  if (source === null || !isUuid(recipeId)) return;
  try {
    const supabase = await createRecipesClient();
    const { error } = await supabase.rpc('save_recipe_source', {
      p_recipe_id: recipeId,
      p_kind: source.kind,
      // A blank address is stored as null.
      p_url: source.url ?? '',
      p_content: source.content,
    });
    if (error) console.error('save recipe source failed', { code: error.code });
  } catch {
    console.error('save recipe source threw');
  }
}
