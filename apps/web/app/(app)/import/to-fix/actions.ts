'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { failure, success, type FormState } from '../../../../lib/forms';
import { parseForm } from '../../../../lib/attention/form-input';
import {
  createIngredient,
  findIngredient,
  keepLine,
  resolveItem,
  resolveLine,
  type IngredientRef,
} from '../../../../lib/attention/mutations';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';

// Every action starts with requireRole, which is a convenience: it decides
// where to redirect. Row-level security is what refuses a request from the
// wrong role, and the database re-checks every value.

/** Refresh every page, so the header badge and the lists agree. */
function refresh(): void {
  revalidatePath('/', 'layout');
}

function matchedMessage(ingredient: IngredientRef, remembered: string | null): string {
  return remembered
    ? `Matched to ${ingredient.name}. Remembered “${remembered}”.`
    : `Matched to ${ingredient.name}.`;
}

/** "Looks right": clear the flag and keep the current match. */
export async function keepLineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('lineId', formData);
  if (!input.ok) return failure(input.message);

  const result = await keepLine(input.data.line);
  if (!result.ok) return failure(result.message);
  refresh();
  return success('Marked as checked.');
}

/** Match a line to an ingredient that already exists. */
export async function matchLineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('match', formData);
  if (!input.ok) return failure(input.message);

  const found = await findIngredient(input.data.ingredient);
  if (!found.ok) return failure(found.message);
  if (found.value === null) {
    return failure('Choose an ingredient from the list, or use “New ingredient”.');
  }

  const resolved = await resolveLine(
    input.data.line,
    found.value,
    input.data.remember,
    'matched_ingredient',
  );
  if (!resolved.ok) return failure(resolved.message);
  refresh();
  return success(matchedMessage(found.value, resolved.value.remembered));
}

/**
 * Create an ingredient and match the line to it. A name that already exists
 * (as a name or an alias) matches the existing ingredient instead, so
 * trying again after a partial failure is safe.
 */
export async function createIngredientAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('create', formData);
  if (!input.ok) return failure(input.message);

  const existing = await findIngredient(input.data.name);
  if (!existing.ok) return failure(existing.message);

  let ingredient = existing.value;
  const alreadyExisted = ingredient !== null;
  if (ingredient === null) {
    const created = await createIngredient({
      name: input.data.name,
      foodGroup: input.data.foodGroup,
      shelfLife: input.data.shelfLife,
    });
    if (!created.ok) return failure(created.message);
    ingredient = created.value;
  }

  const resolved = await resolveLine(
    input.data.line,
    ingredient,
    input.data.remember,
    alreadyExisted ? 'matched_ingredient' : 'new_ingredient',
  );
  if (!resolved.ok) return failure(resolved.message);
  refresh();
  return success(
    alreadyExisted
      ? `“${input.data.name}” already exists, so the line was matched to ${ingredient.name}.`
      : `Added ${ingredient.name} and matched the line to it.`,
  );
}

/** Resolve an open item. It stays in "Recently resolved" for reference. */
export async function resolveItemAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('item', formData);
  if (!input.ok) return failure(input.message);

  const result = await resolveItem(input.data.id, member.userId);
  if (!result.ok) return failure(result.message);
  refresh();
  return success('Resolved.');
}
