'use server';

import { revalidatePath } from 'next/cache';
import { hasOpenImportFailure, recordAttentionItem } from '../../../lib/attention';
import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import {
  importFailedItem,
  safeAddress,
  shouldRecordImportFailure,
} from '../../../lib/recipes/import/attention';
import { findRecipesBySourceUrl } from '../../../lib/recipes/import/duplicates';
import { importRecipe } from '../../../lib/recipes/import/import-recipe';
import { readTypedUrl } from '@beryl/core';
import type { DuplicateRecipe, ImportFormState } from '../../../lib/recipes/import/state';

// requireRole is a convenience here, as on the other recipe pages. This action
// fetches a page on the server for the person, so it must only run for signed-in
// admin and editor members. Nothing is saved here: the person reviews the
// prefilled editor and saves it with saveRecipeAction.

/** Read a recipe from a web address and return it for review. */
export async function importRecipeAction(
  previous: ImportFormState,
  formData: FormData,
): Promise<ImportFormState> {
  await requireRole(RECIPE_EDITOR_ROLES);

  const url = readTypedUrl(formData.get('url'));

  const outcome = await importRecipe(url);
  if (!outcome.ok) {
    // Only a failure the person may come back to is kept: a page with no
    // recipe, or a site error. A repeat of an open one adds nothing.
    // Best effort: a failure to record must not change what the person sees.
    // The item holds the address and a reason code, never page text.
    if (shouldRecordImportFailure(outcome.reason, outcome.noRecipe)) {
      try {
        if (!(await hasOpenImportFailure(safeAddress(url)))) {
          await recordAttentionItem(importFailedItem(url, outcome.reason, outcome.noRecipe));
          // The new item changes the count on the Import tab, which sits in the layout.
          revalidatePath('/', 'layout');
        }
      } catch {
        console.error('record import failure failed');
      }
    }
    return { status: 'error', url, message: outcome.message, noRecipe: outcome.noRecipe };
  }

  let duplicates: DuplicateRecipe[] = [];
  try {
    duplicates = await findRecipesBySourceUrl(outcome.lookupUrls);
  } catch {
    // The notice is a courtesy. A failed lookup must not block the import.
    console.error('duplicate check failed');
  }

  return {
    status: 'ready',
    url,
    attempt: (previous.status === 'ready' ? previous.attempt : 0) + 1,
    values: outcome.values,
    warnings: outcome.warnings,
    partial: outcome.partial,
    host: outcome.host,
    duplicates,
    imageUrl: outcome.imageUrl,
  };
}
