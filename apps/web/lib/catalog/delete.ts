import 'server-only';
import { createRecipesClient, PG_INSUFFICIENT_PRIVILEGE, PG_NO_DATA_FOUND } from '../recipes/db';

/** The database code for "in use": `delete_unused_catalog_entry` raises it. */
export const PG_OBJECT_IN_USE = '55006';

export type DeleteOutcome = 'deleted' | 'in-use' | 'gone' | 'not-allowed' | 'failed';

/**
 * Delete one catalog entry. The database function checks the role, locks the
 * entry, and refuses when anything uses it, so a used entry is never removed
 * whatever the page showed.
 */
export async function deleteCatalogEntry(id: string): Promise<DeleteOutcome> {
  const supabase = await createRecipesClient();
  const { error } = await supabase.rpc('delete_unused_catalog_entry', { p_id: id });
  if (!error) return 'deleted';
  if (error.code === PG_OBJECT_IN_USE) return 'in-use';
  if (error.code === PG_NO_DATA_FOUND) return 'gone';
  if (error.code === PG_INSUFFICIENT_PRIVILEGE) return 'not-allowed';
  console.error('delete_unused_catalog_entry failed', { code: error.code });
  return 'failed';
}
