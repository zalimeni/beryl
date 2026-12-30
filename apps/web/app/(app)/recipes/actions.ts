'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../lib/auth/session';
import { parseCookedTodayInput } from '../../../lib/cooked/input';
import { logCookedToday } from '../../../lib/cooked/mutations';
import { failure, success, type FormState } from '../../../lib/forms';
import { promptAfterCooked } from '../../../lib/plan/leftovers-prompt';
import type { CookedTodayState } from './[id]/cooked-today-state';
import { recordAttentionItem } from '../../../lib/attention';
import { partialRecipeItem } from '../../../lib/recipes/import/attention';
import { isIncompleteImport, INCOMPLETE_FIELD } from '../../../lib/recipes/import/partial';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { parseActionInput } from '../../../lib/recipes/action-input';
import { DELETED_PARAM, SAVED_PARAM, savedFlag } from '../../../lib/recipes/draft';
import {
  bulkStatusMessage,
  bulkTagMessage,
  parseBulkStatusInput,
  parseBulkTagInput,
  type BulkState,
} from '../../../lib/recipes/bulk-status';
import { buildIndex, buildIngredientRows } from '../../../lib/recipes/build-rows';
import {
  deleteRecipe,
  saveRecipe,
  setRecipesStatus,
  setRecipesTag,
  setRecipeStatus,
} from '../../../lib/recipes/mutations';
import { createShareLink, stopSharing } from '../../../lib/sharing/mutations';
import type { ShareState } from '../../../lib/sharing/state';
import { shareUrl } from '../../../lib/sharing/token';
import { attachRecipeImage } from '../../../lib/recipes/images/attach';
import { IMAGE_SOURCE_FIELD } from '../../../lib/recipes/images/paths';
import { IMPORT_RUN_FIELD, isRunId } from '../../../lib/import-log/ids';
import { hostLabel, recordImport } from '../../../lib/import-log/record';
import { SOURCE_DATA_FIELD } from '../../../lib/recipe-sources/kinds';
import { saveRecipeSource } from '../../../lib/recipe-sources/save';
import { isUuid, loadCatalog } from '../../../lib/recipes/queries';
import type { RecipeFormState } from '../../../lib/recipes/state';
import { parseRecipeForm, readFormValues } from '../../../lib/recipes/validate';

// requireRole is a convenience here. Row-level security lets only admin and
// editor members write recipes, whatever the UI does.

/**
 * Create or update a recipe from the editor form. A hidden `id` field means
 * update. Flagged ingredient lines never stop the save: they are stored with
 * `needs_review` set.
 */
export async function saveRecipeAction(
  _previous: RecipeFormState,
  formData: FormData,
): Promise<RecipeFormState> {
  await requireRole(RECIPE_EDITOR_ROLES);

  const values = readFormValues(formData);
  const rawId = formData.get('id');
  const id = typeof rawId === 'string' && rawId !== '' ? rawId : null;
  if (id !== null && !isUuid(id)) {
    return {
      status: 'error',
      message: 'That recipe was not found.',
      fieldErrors: {},
      values,
    };
  }

  const parsed = parseRecipeForm(values);
  if (!parsed.ok) {
    return {
      status: 'error',
      message: 'Fix the highlighted fields and save again.',
      fieldErrors: parsed.errors,
      values,
    };
  }

  const index = buildIndex(await loadCatalog());
  const rows = buildIngredientRows(parsed.data.ingredients, index, parsed.data.buyAs ?? []);
  // A new recipe from a preview-only page is saved not reviewed, with a To fix
  // item that links to it. The recipe page shows its flag while the item is open.
  const incomplete = id === null && isIncompleteImport(formData.get(INCOMPLETE_FIELD));
  const saved = await saveRecipe(id, parsed.data, rows, { reviewed: !incomplete });
  if (!saved.ok) {
    return { status: 'error', message: saved.message, fieldErrors: {}, values };
  }
  if (incomplete) {
    // Best effort: the recipe is saved, so a failure here must not block the redirect.
    const recorded = await recordAttentionItem(
      partialRecipeItem(saved.value, parsed.data.sourceUrl),
    );
    if (!recorded.ok) console.error('record incomplete recipe item failed');
  }

  // A new recipe from a link keeps the page's picture. The address is only
  // text here: attachRecipeImage fetches it through the guarded fetch. A
  // failure means no picture, never a failed save.
  const imageSource = formData.get(IMAGE_SOURCE_FIELD);
  if (id === null && typeof imageSource === 'string' && imageSource !== '') {
    try {
      const attached = await attachRecipeImage(saved.value, imageSource);
      if (!attached.ok) console.error('recipe image not kept', { reason: attached.reason });
    } catch {
      console.error('recipe image step failed');
    }
  }

  // A new recipe from a link keeps the page's reader view as its source data.
  // It comes from the browser like the rest of the form, and is stored as text.
  // Best effort: saveRecipeSource never throws and never changes the save.
  const sourceData = formData.get(SOURCE_DATA_FIELD);
  if (id === null && typeof sourceData === 'string' && sourceData !== '') {
    await saveRecipeSource(saved.value, {
      kind: 'link',
      url: parsed.data.sourceUrl,
      content: sourceData,
    });
  }

  // A new recipe from the link import is logged under the import's run id.
  // Best effort: recordImport never throws and never changes the save.
  const runId = formData.get(IMPORT_RUN_FIELD);
  if (id === null && isRunId(runId)) {
    await recordImport(
      { id: runId, source: 'link', label: hostLabel(parsed.data.sourceUrl) },
      { created: [saved.value], replaced: [] },
    );
  }

  // A save can add or clear flagged lines, which changes the count on the Import
  // tab. That tab sits in the shared layout, so refresh the layout too.
  revalidatePath('/', 'layout');
  // The flag tells the recipe page to clear the draft the form kept on the
  // device. redirect() throws, so it must stay outside any try block.
  redirect(`/recipes/${saved.value}?${SAVED_PARAM}=${savedFlag(id)}`);
}

/** Set a recipe's status from the detail page. */
export async function setStatusAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseActionInput('status', formData);
  if (!input.ok) return failure('Choose to try or keep.');

  const result = await setRecipeStatus(input.data.id, input.data.status);
  if (!result.ok) return failure(result.message);
  revalidatePath('/recipes');
  revalidatePath(`/recipes/${input.data.id}`);
  return success('Status updated.');
}

/**
 * The select bar's one action: set the status of the ticked recipes, or add
 * or remove a tag on them. One action, so the bar also works without
 * JavaScript. The list refreshes in place and the ticks clear.
 */
export async function changeSelectedAction(
  _previous: BulkState,
  formData: FormData,
): Promise<BulkState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  if (formData.has('tagAction')) return changeTags(formData);
  const input = parseBulkStatusInput(formData);
  if (!input.ok) return failure(input.message);

  const result = await setRecipesStatus(input.ids, input.status);
  // Before the check: a later batch can fail after earlier ones changed. It
  // also empties the browser's cache of visited pages, the plan among them.
  revalidatePath('/recipes');
  if (!result.ok) return failure(result.message);
  return success(bulkStatusMessage(result.value, input.ids.length, input.status));
}

/** The tag half of `changeSelectedAction`, which has checked the role. */
async function changeTags(formData: FormData): Promise<BulkState> {
  const input = parseBulkTagInput(formData);
  if (!input.ok) return failure(input.message);

  const result = await setRecipesTag(input.ids, input.tag, input.present);
  // Before the check, as for a status change.
  revalidatePath('/recipes');
  if (!result.ok) return failure(result.message);
  const message = bulkTagMessage(result.value, input.ids.length, input.tag, input.present);
  return { status: 'success', message, tag: input.tag };
}

/**
 * Delete a recipe for good. The edit page asks for a second press first.
 */
export async function deleteRecipeAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseActionInput('recipeId', formData);
  if (!input.ok) return failure('That recipe was not found.');

  const result = await deleteRecipe(input.data.id);
  if (!result.ok) return failure(result.message);
  // The recipe's flagged lines go with it, so the tab count changes. Refresh the layout.
  revalidatePath('/', 'layout');
  redirect(`/recipes?${DELETED_PARAM}=${input.data.id}`);
}

/** "Cooked today" on a recipe page. A small confirmation shows by the button. */
export async function cookedTodayAction(
  _previous: CookedTodayState,
  formData: FormData,
): Promise<CookedTodayState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const parsed = parseCookedTodayInput(formData);
  if (!parsed.ok) return failure(parsed.message);
  const result = await logCookedToday(parsed.value.recipeId);
  if (!result.ok) return failure(result.message);
  revalidatePath(`/recipes/${parsed.value.recipeId}`);
  revalidatePath('/plan');
  const done = success('Marked cooked today.');
  // A cook linked to a planned meal may open the optional "Leftovers?" card
  // (#460). A cook with no planned meal has no batch or slot to judge by.
  if (result.planEntryId === undefined) return done;
  const prompt = await promptAfterCooked(result.planEntryId);
  return prompt ? { ...done, leftovers: prompt } : done;
}

/** "Share" and "Make a new link" on a recipe page. The new link shows once. */
export async function shareRecipeAction(
  _previous: ShareState,
  formData: FormData,
): Promise<ShareState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseActionInput('recipeId', formData);
  if (!input.ok) return { status: 'error', message: 'That recipe was not found.' };
  const result = await createShareLink(input.data.id);
  if (!result.ok) return { status: 'error', message: result.message };
  const requestHeaders = await headers();
  const url = shareUrl(
    requestHeaders.get('x-forwarded-proto'),
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'),
    result.value,
  );
  if (url === null) {
    return { status: 'error', message: 'The link could not be built. Try again.' };
  }
  revalidatePath(`/recipes/${input.data.id}`);
  return { status: 'link', url };
}

/** "Stop sharing" on a recipe page. */
export async function stopSharingAction(
  _previous: ShareState,
  formData: FormData,
): Promise<ShareState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseActionInput('recipeId', formData);
  if (!input.ok) return { status: 'error', message: 'That recipe was not found.' };
  const result = await stopSharing(input.data.id);
  if (!result.ok) return { status: 'error', message: result.message };
  revalidatePath(`/recipes/${input.data.id}`);
  return { status: 'stopped' };
}
