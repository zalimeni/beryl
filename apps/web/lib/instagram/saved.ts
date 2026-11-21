import 'server-only';
import { createRecipesClient } from '../recipes/db';

/** Links per query, so each request address stays short. */
const LINKS_PER_QUERY = 100;

/**
 * The source links among `urls` that a saved recipe already has. It runs as
 * the signed-in member, so row-level security applies.
 */
export async function findImportedSourceUrls(urls: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (urls.length === 0) return found;
  const supabase = await createRecipesClient();
  for (let start = 0; start < urls.length; start += LINKS_PER_QUERY) {
    const group = urls.slice(start, start + LINKS_PER_QUERY);
    const { data, error } = await supabase
      .from('recipes')
      .select('source_url')
      .in('source_url', group);
    if (error) throw new Error('find imported instagram posts', { cause: error });
    for (const row of data) if (row.source_url !== null) found.add(row.source_url);
  }
  return found;
}
