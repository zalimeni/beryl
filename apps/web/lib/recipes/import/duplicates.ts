import 'server-only';
import { instagramPostOf } from '@beryl/core';
import { createRecipesClient } from '../db';
import { EXISTING_COLUMNS, toExisting, type ExistingRow } from './existing';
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
  const rows = new Map((data as ExistingRow[]).map((row) => [row.id, row]));
  // A post saved with a query or in another form of its address is the same post.
  for (const code of new Set(urls.flatMap((url) => instagramPostOf(url)?.code ?? []))) {
    const like = await supabase
      .from('recipes')
      .select(EXISTING_COLUMNS)
      .like('source_url', `%instagram.com/%${code}%`)
      .order('updated_at', { ascending: false })
      .limit(MAX_DUPLICATES * 4);
    if (like.error) throw new Error('find saved instagram post', { cause: like.error });
    for (const row of like.data as ExistingRow[]) {
      if (instagramPostOf(row.source_url ?? '')?.code === code) rows.set(row.id, row);
    }
  }
  return toExisting([...rows.values()].slice(0, MAX_DUPLICATES));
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
