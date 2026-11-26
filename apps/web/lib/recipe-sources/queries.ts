import 'server-only';
import { createRecipesClient } from '../recipes/db';
import { isUuid } from '../recipes/queries';
import { isSourceKind, type RecipeSource } from './kinds';

/**
 * The source of one recipe, or null when it has none (a recipe from before
 * sources were kept, or one added by hand). Row-level security lets admin and
 * editor members read it.
 */
export async function getRecipeSource(recipeId: string): Promise<RecipeSource | null> {
  if (!isUuid(recipeId)) return null;
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipe_sources')
    .select('source_kind, source_url, captured_at, content')
    .eq('recipe_id', recipeId)
    .maybeSingle();
  if (error) throw new Error('load recipe source', { cause: error });
  if (data === null || !isSourceKind(data.source_kind)) return null;
  return {
    kind: data.source_kind,
    url: data.source_url,
    capturedAt: data.captured_at,
    content: data.content,
  };
}

/**
 * Which of these recipes have a source. The content is not read, so a list of
 * recipes stays small. Never throws: on a failure it returns an empty set.
 */
export async function recipeIdsWithSource(recipeIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(recipeIds.filter(isUuid))];
  if (ids.length === 0) return new Set();
  // The link is a courtesy. A failed lookup is logged by code and shows no
  // link, and never fails the page.
  try {
    const supabase = await createRecipesClient();
    const { data, error } = await supabase
      .from('recipe_sources')
      .select('recipe_id')
      .in('recipe_id', ids);
    if (error) {
      console.error('load recipe source ids failed', { code: error.code });
      return new Set();
    }
    return new Set(data.map((row) => row.recipe_id));
  } catch {
    console.error('load recipe source ids threw');
    return new Set();
  }
}
