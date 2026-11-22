'use server';

import { revalidatePath } from 'next/cache';
import { failure, success, type FormState } from '../../../lib/forms';
import { createGroceriesClient, describeDbError } from '../../../lib/groceries/db';
import { parseId } from '../../../lib/groceries/validate';
import { requireRole } from '../../../lib/auth/session';
import { TAB_ROLES } from '../../../lib/nav/tabs';

const PATH = '/groceries';

/** Remove a queued item that no device has added yet. */
export async function removeQueued(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(TAB_ROLES.groceries);
  const id = parseId(formData.get('id'));
  if (id === null) return failure('That item was not found.');

  const supabase = await createGroceriesClient();
  const { data, error } = await supabase.from('grocery_queue').delete().eq('id', id).select('id');
  if (error) return failure(describeDbError(error, 'remove queued item'));
  if (data.length === 0) {
    return failure('That item was already added to the list, or it was removed.');
  }
  revalidatePath(PATH);
  return success('Removed.');
}
