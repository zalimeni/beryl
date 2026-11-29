'use server';

import { revalidatePath } from 'next/cache';
import { MAX_IMAGE_BYTES } from '@beryl/core';
import { requireRole } from '../../../../../lib/auth/session';
import { failure, success, type FormState } from '../../../../../lib/forms';
import { RECIPE_EDITOR_ROLES } from '../../../../../lib/recipes/access';
import { parseActionInput } from '../../../../../lib/recipes/action-input';
import { createRecipesClient } from '../../../../../lib/recipes/db';
import { PICTURE_FILE_FIELD } from '../../../../../lib/recipes/images/paths';
import {
  fetchPictureFromLink,
  PICTURE_FAILURE_MESSAGES,
  removeRecipePicture,
  uploadPictureBytes,
  type ChangeOutcome,
} from '../../../../../lib/recipes/images/replace';

// requireRole is a convenience here. The table and storage policies let only
// admin and editor members change a recipe or its picture, whatever the UI does.

function finish(recipeId: string, outcome: ChangeOutcome, done: string): FormState {
  if (!outcome.ok) return failure(PICTURE_FAILURE_MESSAGES[outcome.reason]);
  // The list and the recipe page show the picture.
  revalidatePath('/recipes');
  revalidatePath(`/recipes/${recipeId}`);
  revalidatePath(`/recipes/${recipeId}/edit`);
  return success(done);
}

/** Remove the recipe's picture and its files. */
export async function removePictureAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseActionInput('recipeId', formData);
  if (!input.ok) return failure(PICTURE_FAILURE_MESSAGES['no-recipe']);
  const outcome = await removeRecipePicture(await createRecipesClient(), input.data.id);
  return finish(input.data.id, outcome, 'Picture removed.');
}

/** Fetch the picture again from the recipe's own link, replacing the one it has. */
export async function fetchPictureAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseActionInput('recipeId', formData);
  if (!input.ok) return failure(PICTURE_FAILURE_MESSAGES['no-recipe']);
  const outcome = await fetchPictureFromLink(await createRecipesClient(), input.data.id);
  return finish(input.data.id, outcome, 'Picture fetched from the link.');
}

/**
 * Keep a picture from the phone. The file is untrusted: the size is checked
 * before it is read, and the type from its content, not its name.
 */
export async function uploadPictureAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseActionInput('recipeId', formData);
  if (!input.ok) return failure(PICTURE_FAILURE_MESSAGES['no-recipe']);
  const file = formData.get(PICTURE_FILE_FIELD);
  if (!(file instanceof File) || file.size === 0) return failure('Choose a picture first.');
  if (file.size > MAX_IMAGE_BYTES) return failure(PICTURE_FAILURE_MESSAGES.size);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const outcome = await uploadPictureBytes(await createRecipesClient(), input.data.id, bytes);
  return finish(input.data.id, outcome, 'Picture changed.');
}
