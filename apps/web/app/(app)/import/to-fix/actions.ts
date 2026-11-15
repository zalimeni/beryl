'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { failure, success, type FormState } from '../../../../lib/forms';
import { parseForm } from '../../../../lib/attention/form-input';
import { withAliasSentence } from '../../../../lib/attention/alias';
import {
  createIngredientForLine,
  findIngredient,
  keepLine,
  reopenItem,
  resolveItem,
  matchLine,
} from '../../../../lib/attention/mutations';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';

// Every action starts with requireRole, which is a convenience: it decides
// where to redirect. Row-level security is what refuses a request from the
// wrong role, and the database re-checks every value.

/** Refresh every page, so the header badge and the lists agree. */
function refresh(): void {
  revalidatePath('/', 'layout');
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

  const matched = await matchLine(input.data.line, found.value, input.data.remember);
  if (!matched.ok) return failure(matched.message);
  refresh();
  const { ingredient, alias, aliasResult } = matched.value;
  return success(withAliasSentence(`Matched to ${ingredient.name}.`, aliasResult, alias));
}

/**
 * Create an ingredient and match the line to it, in one database call. A name
 * that already exists (as a name or an alias) matches the existing ingredient
 * instead. Nothing is left half done, so trying again is safe.
 */
export async function createIngredientAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('create', formData);
  if (!input.ok) return failure(input.message);

  const result = await createIngredientForLine(
    input.data.line,
    {
      name: input.data.name,
      foodGroup: input.data.foodGroup,
      shelfLife: input.data.shelfLife,
    },
    input.data.remember,
  );
  if (!result.ok) return failure(result.message);
  refresh();
  const { ingredient, created, alias, aliasResult } = result.value;
  const message = created
    ? `Added ${ingredient.name} and matched the line to it.`
    : `“${input.data.name}” already exists, so the line was matched to ${ingredient.name}.`;
  return success(withAliasSentence(message, aliasResult, alias));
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

/** Reopen a resolved item. It goes back to the open list. */
export async function reopenItemAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('item', formData);
  if (!input.ok) return failure(input.message);

  const result = await reopenItem(input.data.id);
  if (!result.ok) return failure(result.message);
  refresh();
  return success('Reopened.');
}
