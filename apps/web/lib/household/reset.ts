import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types';
import { removeAllRecipePictures } from './reset-pictures';

type Client = SupabaseClient<Database>;

export type ResetResult =
  | { readonly ok: true; readonly picturesRemoved: boolean; readonly catalogReset: boolean }
  | { readonly ok: false; readonly message: string };

/**
 * Reset the household's data. The database step runs first, in one
 * transaction (the catalog option is part of it); the function checks that
 * the caller is an admin. Only when it succeeds does this remove the picture
 * files. A failure in the database step deletes nothing, and a failure in
 * the picture step leaves private files.
 */
export async function resetHouseholdData(
  supabase: Client,
  options: { readonly resetCatalog?: boolean } = {},
): Promise<ResetResult> {
  const { error } = await supabase.rpc('reset_household_data', {
    p_reset_catalog: options.resetCatalog === true,
  });
  if (error) {
    console.error('reset household data failed', { code: error.code });
    if (error.code === '42501') {
      return { ok: false, message: 'Only an admin can reset household data.' };
    }
    return { ok: false, message: 'The reset did not go through. Nothing was deleted.' };
  }
  let picturesRemoved = false;
  try {
    picturesRemoved = await removeAllRecipePictures(supabase);
  } catch (error) {
    console.error('reset pictures threw', {
      cause: error instanceof Error ? error.message : 'unknown',
    });
  }
  return { ok: true, picturesRemoved, catalogReset: options.resetCatalog === true };
}
