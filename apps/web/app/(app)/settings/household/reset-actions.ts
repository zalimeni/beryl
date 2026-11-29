'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { failure, success, type FormState } from '../../../../lib/forms';
import { resetHouseholdData } from '../../../../lib/household/reset';
import { isResetFormConfirmed, wantsCatalogReset } from '../../../../lib/household/reset-input';
import { createPreferencesClient } from '../../../../lib/preferences/client';

/**
 * Reset the household's data. requireRole is a convenience: the database
 * function checks for an admin itself and refuses anyone else. The server
 * checks the typed word again, whatever the button did.
 */
export async function resetHouseholdAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(['admin']);
  if (!isResetFormConfirmed(formData)) {
    return failure('Type RESET to confirm. Nothing was deleted.');
  }
  const supabase = await createPreferencesClient();
  const result = await resetHouseholdData(supabase, {
    resetCatalog: wantsCatalogReset(formData),
  });
  if (!result.ok) return failure(result.message);
  // Counts in the tab bar and every list change.
  revalidatePath('/', 'layout');
  return success(
    result.picturesRemoved
      ? 'Household data reset.'
      : 'Household data reset. Some picture files could not be removed. They stay private.',
  );
}
