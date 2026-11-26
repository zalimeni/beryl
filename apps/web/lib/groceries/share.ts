import 'server-only';
import { buildSharePayload, type SharePayload } from '@beryl/core';
import { createGroceriesClient } from './db';
import { toShareLines, type ShareQueryRow } from './share-lines';

/**
 * The share text for every `pending` line of the household, as the signed-in
 * member sees it (RLS: members read `grocery_queue` and
 * `grocery_queue_recipes`). Oldest first, like the pull. Throws on a
 * database error.
 */
export async function loadSharePayload(): Promise<SharePayload> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('grocery_queue')
    .select('id, title, amount_text, grocery_queue_recipes(recipes(id, title))')
    .eq('status', 'pending')
    .order('created_at')
    .order('id');
  if (error) throw new Error('load share lines', { cause: error });
  return buildSharePayload(toShareLines((data ?? []) as unknown as ShareQueryRow[]));
}
