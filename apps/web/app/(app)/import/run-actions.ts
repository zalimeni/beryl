'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';

/**
 * Sent when a background import ends. The import's steps are plain requests,
 * which cannot clear the browser's page cache (#533), so this does.
 */
export async function importChangedAction(): Promise<void> {
  await requireRole(RECIPE_EDITOR_ROLES);
  revalidatePath('/', 'layout');
}
