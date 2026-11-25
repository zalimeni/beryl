import 'server-only';
import { createRecipesClient } from '../db';
import { EXISTING_COLUMNS, toExisting } from './existing';
import { isEdited, type ExistingRecipe } from './replace';
import type { DuplicateRecipe } from './state';

const MAX_DUPLICATES = 5;

/**
 * Saved recipes whose source address is one of `urls`, with what a replace
 * needs to know about each. The query runs as the signed-in member, so
 * row-level security applies. An empty list gives an empty result without a
 * query.
 */
export async function findExistingBySourceUrl(urls: readonly string[]): Promise<ExistingRecipe[]> {
  if (urls.length === 0) return [];
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('recipes')
    .select(EXISTING_COLUMNS)
    .in('source_url', [...urls])
    .order('updated_at', { ascending: false })
    .limit(MAX_DUPLICATES);
  if (error) throw new Error('find recipes by source address', { cause: error });
  return toExisting(data);
}

/** The saved recipes with the same source address, for the "already saved" panel. */
export async function findRecipesBySourceUrl(urls: readonly string[]): Promise<DuplicateRecipe[]> {
  const found = await findExistingBySourceUrl(urls);
  return found.map((recipe) => ({
    id: recipe.id,
    title: recipe.title,
    edited: isEdited(recipe),
  }));
}
