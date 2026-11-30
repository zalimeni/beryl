'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { parseForm } from '../../../../lib/attention/form-input';
import { makeLineIngredient } from '../../../../lib/corrections/text-lines';
import { failure, success, type FormState } from '../../../../lib/forms';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';

/**
 * "Make it an ingredient": undo "Not an ingredient". The line goes back to
 * To fix, where a person reads it again. requireRole decides where to
 * redirect; row-level security refuses the wrong role.
 */
export async function makeIngredientAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('lineId', formData);
  if (!input.ok) return failure(input.message);
  const result = await makeLineIngredient(input.data.line);
  if (!result.ok) return failure(result.message);
  revalidatePath('/', 'layout');
  return success('It is an ingredient again, and waits in To fix.');
}
