'use server';

import { requireRole } from '../../../lib/auth/session';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { findRecipesBySourceUrl } from '../../../lib/recipes/import/duplicates';
import { importRecipe } from '../../../lib/recipes/import/import-recipe';
import { readTypedUrl } from '../../../lib/recipes/import/url-guard';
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
    // Hook: when the needs-attention list exists, record failed imports here
    // (the kind of failure and the host only, never the page text).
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
    host: outcome.host,
    duplicates,
  };
}
