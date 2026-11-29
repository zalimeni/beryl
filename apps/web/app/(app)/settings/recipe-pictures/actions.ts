'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { createRecipesClient } from '../../../../lib/recipes/db';
import { backfillPictures, parsePerRun } from '../../../../lib/recipes/images/backfill';
import { isUuid } from '../../../../lib/recipes/queries';
import type { BackfillState } from './state';

/**
 * Fetch pictures for recipes that have a link and no picture, a few at a
 * time. requireRole is a convenience: the table and storage policies let
 * only admin and editor members change a recipe, and the run uses the
 * signed-in member's own client. The limit is checked here, whatever the form sent.
 */
export async function fetchPicturesAction(
  _previous: BackfillState,
  formData: FormData,
): Promise<BackfillState> {
  await requireRole(['admin']);
  const limit = parsePerRun(formData.get('limit'));
  const rawAfter = formData.get('after');
  const after = typeof rawAfter === 'string' && isUuid(rawAfter) ? rawAfter : null;
  const summary = await backfillPictures(await createRecipesClient(), limit, after);
  if (summary === null) {
    return { status: 'error', message: 'Could not read the recipes. Try again.', summary: null };
  }
  revalidatePath('/recipes');
  return { status: 'done', message: '', summary };
}
