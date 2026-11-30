'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { recipeOfFlaggedLine, shareOfferFor } from '../../../../lib/feedback/share-offer';
import { failure, success, successWithShare, type FormState } from '../../../../lib/forms';
import { parseForm } from '../../../../lib/attention/form-input';
import { createdMessage, matchedMessage, withAliasSentence } from '../../../../lib/attention/alias';
import {
  createIngredientForLine,
  findIngredient,
  keepLine,
  reopenItem,
  resolveItem,
  matchLine,
} from '../../../../lib/attention/mutations';
import { markNotIngredient } from '../../../../lib/corrections/text-lines';
import { REPLACE_ITEM_MESSAGES, replaceTarget } from '../../../../lib/attention/replace-item';
import { loadReplaceItem } from '../../../../lib/attention/replace-item-db';
import { replaceSavedFromPage } from '../../../../lib/recipes/import/replace-saved';
import type { Json } from '../../../../lib/supabase/database.types';
import { RECIPE_EDITOR_ROLES } from '../../../../lib/recipes/access';
import { buildIndex } from '../../../../lib/recipes/build-rows';
import { createRecipesClient } from '../../../../lib/recipes/db';
import { loadCatalog } from '../../../../lib/recipes/queries';
import { rematchBatch } from '../../../../lib/attention/rematch-lines';
import { readCursor, rematchMessage, type RematchState } from '../../../../lib/attention/rematch';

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

  const flaggedIn = await recipeOfFlaggedLine(input.data.line);
  const result = await keepLine(input.data.line);
  if (!result.ok) return failure(result.message);
  refresh();
  return successWithShare('Marked as checked.', await shareOfferFor(flaggedIn));
}

/**
 * "Not an ingredient": a step, a heading, or a note. The line stays on the
 * recipe as text, and leaves To fix and groceries.
 */
export async function markNotIngredientAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('lineId', formData);
  if (!input.ok) return failure(input.message);

  const flaggedIn = await recipeOfFlaggedLine(input.data.line);
  const result = await markNotIngredient(input.data.line);
  if (!result.ok) return failure(result.message);
  refresh();
  return successWithShare(
    'Marked as not an ingredient. It stays on the recipe as text.',
    await shareOfferFor(flaggedIn),
  );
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

  const flaggedIn = await recipeOfFlaggedLine(input.data.line);
  const matched = await matchLine(input.data.line, found.value, input.data.remember);
  if (!matched.ok) return failure(matched.message);
  refresh();
  const { ingredient, alias, aliasResult, alsoMatched } = matched.value;
  return successWithShare(
    withAliasSentence(matchedMessage(ingredient.name, alsoMatched), aliasResult, alias),
    await shareOfferFor(flaggedIn),
  );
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

  const flaggedIn = await recipeOfFlaggedLine(input.data.line);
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
  const { ingredient, created, alias, aliasResult, alsoMatched } = result.value;
  const message = createdMessage(ingredient.name, created, input.data.name, alsoMatched);
  return successWithShare(
    withAliasSentence(message, aliasResult, alias),
    await shareOfferFor(flaggedIn),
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

/**
 * "Replace" on an "Imported again; replace?" item: read the page again on the
 * server and replace the saved recipe with it, edited or not, as the person
 * chose. Only the item's id comes from the browser. The item is resolved once
 * the recipe is replaced.
 */
export async function replaceImportedAgainAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('item', formData);
  if (!input.ok) return failure(input.message);

  let target;
  try {
    const row = await loadReplaceItem(input.data.id);
    target = row === null ? null : replaceTarget(row);
  } catch {
    console.error('load replace item failed');
    return failure('Something went wrong. Try again.');
  }
  if (target === null) return failure(REPLACE_ITEM_MESSAGES.gone);

  const replaced = await replaceSavedFromPage(target.url, target.recipeId);
  if (!replaced.ok) return failure(replaced.message);

  const resolved = await resolveItem(input.data.id, member.userId);
  refresh();
  // The recipe is replaced already. A failure to resolve is not shown as one.
  if (!resolved.ok) console.error('resolve replaced item failed');
  return success(REPLACE_ITEM_MESSAGES.replaced);
}

/** "Keep mine" on an "Imported again; replace?" item: leave the recipe as it is and resolve. */
export async function keepMineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const member = await requireRole(RECIPE_EDITOR_ROLES);
  const input = parseForm('item', formData);
  if (!input.ok) return failure(input.message);

  // Note on the item that it was kept, so a later share of the same page stays quiet.
  let detail: Json;
  try {
    const row = await loadReplaceItem(input.data.id);
    if (row === null || row.resolved_at !== null) return failure(REPLACE_ITEM_MESSAGES.gone);
    const old = row.detail;
    const base = typeof old === 'object' && old !== null && !Array.isArray(old) ? old : {};
    detail = { ...(base as Record<string, Json>), resolution: 'kept' };
  } catch {
    console.error('load kept item failed');
    return failure('Something went wrong. Try again.');
  }

  const result = await resolveItem(input.data.id, member.userId, detail);
  if (!result.ok) return failure(result.message);
  refresh();
  return success(REPLACE_ITEM_MESSAGES.kept);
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

/**
 * "Match again with the catalog": read one batch of unmatched lines again
 * with the current catalog and write the matches. A large collection takes
 * several presses; the form carries the place to continue from. Nothing is
 * recorded as a person's fix, so a later save reads the lines again.
 */
export async function rematchLinesAction(
  _prev: RematchState,
  formData: FormData,
): Promise<RematchState> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const after = readCursor(formData.get('after'));
  if (after === undefined)
    return { status: 'error', message: 'Something went wrong. Try again.', next: null };

  try {
    const [catalog, supabase] = await Promise.all([loadCatalog(), createRecipesClient()]);
    const batch = await rematchBatch(supabase, buildIndex(catalog), after);
    refresh();
    return { status: 'success', message: rematchMessage(batch), next: batch.next };
  } catch (error) {
    const code = (error as { cause?: { code?: string } }).cause?.code;
    console.error('rematch lines failed', { code });
    const message =
      code === '42501'
        ? 'You do not have permission to do that.'
        : 'Something went wrong. Try again.';
    return { status: 'error', message, next: after };
  }
}
