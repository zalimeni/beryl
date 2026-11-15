'use server';

import { revalidatePath } from 'next/cache';
import { failure, success, type FormState } from '../../../lib/forms';
import { createGroceriesClient, describeDbError } from '../../../lib/groceries/db';
import { parseId, parseQueueTitle } from '../../../lib/groceries/validate';
import { requireRole } from '../../../lib/auth/session';
import { TAB_ROLES } from '../../../lib/nav/tabs';

const PATH = '/groceries';

/**
 * Queue an item for the next sync. requireRole is a convenience: RLS lets
 * only members who may see the grocery list insert.
 */
export async function queueItem(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(TAB_ROLES.groceries);
  const parsed = parseQueueTitle(formData.get('title'));
  if (!parsed.ok) return failure(parsed.message);

  const supabase = await createGroceriesClient();
  const { error } = await supabase.from('grocery_queue').insert({ title: parsed.value });
  if (error) return failure(describeDbError(error, 'queue item'));
  revalidatePath(PATH);
  return success(`${parsed.value} will be added at the next sync.`);
}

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
