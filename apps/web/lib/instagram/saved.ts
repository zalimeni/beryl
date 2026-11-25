import 'server-only';
import { createRecipesClient } from '../recipes/db';
import { EXISTING_COLUMNS, toExisting, type ExistingRow } from '../recipes/import/existing';
import type { ExistingRecipe } from '../recipes/import/replace';

/** Links per query, so each request address stays short. */
const LINKS_PER_QUERY = 100;

/**
 * The saved recipes whose source address is one of `urls`, with what a replace
 * needs to know about each. It runs as the signed-in member, so row-level
 * security applies. Unlike `findExistingBySourceUrl` it has no cap on the
 * number of recipes, because a collection can hold hundreds of posts.
 */
export async function findSavedBySourceUrls(urls: readonly string[]): Promise<ExistingRecipe[]> {
  const rows: ExistingRow[] = [];
  if (urls.length === 0) return [];
  const supabase = await createRecipesClient();
  for (let start = 0; start < urls.length; start += LINKS_PER_QUERY) {
    const group = urls.slice(start, start + LINKS_PER_QUERY);
    const { data, error } = await supabase
      .from('recipes')
      .select(EXISTING_COLUMNS)
      .in('source_url', group);
    if (error) throw new Error('find saved instagram posts', { cause: error });
    rows.push(...(data as ExistingRow[]));
  }
  return toExisting(rows);
}
