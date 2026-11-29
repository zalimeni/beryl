import 'server-only';
import { createRecipesClient } from '../recipes/db';
import type { ReplaceItemRow } from './replace-item';

/** The columns Replace needs from one item, or null when it is not found. */
export async function loadReplaceItem(itemId: string): Promise<ReplaceItemRow | null> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .select('kind, recipe_id, detail, resolved_at, recipes(source_url)')
    .eq('id', itemId)
    .maybeSingle();
  if (error) throw new Error('load replace item', { cause: error });
  if (data === null) return null;
  const { recipes, ...item } = data;
  return { ...item, recipe_source_url: recipes?.source_url ?? null };
}
