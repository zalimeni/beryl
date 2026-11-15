import 'server-only';
import { createRecipesClient } from '../db';
import type { DuplicateRecipe } from './state';

const MAX_DUPLICATES = 5;

/**
 * Saved recipes whose source address is one of `urls`. The query runs as the
 * signed-in member, so row-level security applies. An empty list gives an
 * empty result without a query.
 */
export async function findRecipesBySourceUrl(urls: readonly string[]): Promise<DuplicateRecipe[]> {
  if (urls.length === 0) return [];
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipes')
    .select('id, title')
    .in('source_url', [...urls])
    .order('updated_at', { ascending: false })
    .limit(MAX_DUPLICATES)
    .overrideTypes<DuplicateRecipe[], { merge: false }>();
  if (error) throw new Error('find recipes by source address', { cause: error });
  return data;
}
