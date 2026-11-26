'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { hasOpenImportFailure, recordAttentionItem } from '../../../lib/attention';
import { requireRole } from '../../../lib/auth/session';
import { hostLabel, recordImport } from '../../../lib/import-log/record';
import { saveRecipeSource } from '../../../lib/recipe-sources/save';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import {
  importFailedItem,
  safeAddress,
  shouldRecordImportFailure,
} from '../../../lib/recipes/import/attention';
import {
  findExistingBySourceUrl,
  findRecipesBySourceUrl,
} from '../../../lib/recipes/import/duplicates';
import { replaceFromPage } from '../../../lib/recipes/import/replace-from-page';
import { buildIndex } from '../../../lib/recipes/build-rows';
import { attachRecipeImage } from '../../../lib/recipes/images/attach';
import { replaceRecipe } from '../../../lib/recipes/mutations';
import { isUuid, loadCatalog } from '../../../lib/recipes/queries';
import { importRecipe } from '../../../lib/recipes/import/import-recipe';
import { readTypedUrl } from '@beryl/core';
import type {
  DuplicateRecipe,
  ImportFormState,
  ReplaceFormState,
} from '../../../lib/recipes/import/state';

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
    runId: crypto.randomUUID(),
    source: outcome.source,
  };
}

/**
 * Replace a saved recipe with a fresh read of the page it came from. The
 * person pressed "Replace" in the "already saved" panel, so an edited recipe
 * is replaced too. The page is read again here: only the address and the
 * recipe's id come from the browser. A success goes to the recipe.
 */
export async function replaceRecipeAction(
  _previous: ReplaceFormState,
  formData: FormData,
): Promise<ReplaceFormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const url = readTypedUrl(formData.get('url'));
  const recipeId = formData.get('recipeId');
  if (typeof recipeId !== 'string' || !isUuid(recipeId)) {
    return { status: 'error', message: 'That recipe was not found.' };
  }

  let wrote = false;
  const result = await replaceFromPage(url, recipeId, {
    readPage: (address) => importRecipe(address),
    findExisting: findExistingBySourceUrl,
    loadIndex: async () => buildIndex(await loadCatalog()),
    replace: async (id, input, rows) => {
      const replaced = await replaceRecipe(id, input, rows);
      // A replace that wrote nothing changed no recipe, so the log skips it.
      wrote = replaced.ok && replaced.unchanged !== true;
      return replaced;
    },
    attachPicture: async (id, imageUrl) => {
      const attached = await attachRecipeImage(id, imageUrl, undefined, { onlyIfNone: true });
      if (!attached.ok) console.error('recipe image not kept', { reason: attached.reason });
    },
  });
  if (!result.ok) return { status: 'error', message: result.message };
  // A replace from the page stores the page again as the recipe's source data.
  await saveRecipeSource(result.id, { kind: 'link', url, content: result.source });
  if (wrote) {
    await recordImport(
      { id: crypto.randomUUID(), source: 'link', label: hostLabel(url) },
      { created: [], replaced: [result.id] },
    );
  }

  // Lines to fix may have changed, which changes the count on the Import tab.
  revalidatePath('/', 'layout');
  redirect(`/recipes/${result.id}`);
}
