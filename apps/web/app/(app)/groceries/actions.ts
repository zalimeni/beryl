'use server';

import { revalidatePath } from 'next/cache';
import { failure, success, type FormState } from '../../../lib/forms';
import { createGroceriesClient, describeDbError } from '../../../lib/groceries/db';
import { parseId } from '../../../lib/groceries/validate';
import {
  loadReview,
  saveCatalogKinds,
  setCatalogKind,
  setLineKinds,
} from '../../../lib/groceries/review';
import {
  lineKindResult,
  parseLineKind,
  parseRemoveLine,
  parseRestore,
  parseSetKind,
  type FixResult,
} from '../../../lib/groceries/review-fix';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { removeRecipeLine, restoreRecipeLines } from '../../../lib/recipes/remove-line';
import { parseReviewInput, planSend } from '../../../lib/groceries/review-input';
import { createSendGuard } from '../../../lib/groceries/send-guard';
import { sendGroceryLines } from '../../../lib/groceries/send';
import { loadGroceries } from '../../../lib/groceries/queries';
import type { GroceryLineRow } from '../../../lib/groceries/types';
import { loadSharePayload } from '../../../lib/groceries/share';
import { clearBasket, sendBasketLines } from '../../../lib/groceries/basket';
import { requireRole } from '../../../lib/auth/session';
import { TAB_ROLES } from '../../../lib/nav/tabs';

const PATH = '/groceries';

/** Remove a queued item that no device has added yet. */
export async function removeQueued(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(TAB_ROLES.groceries);
  const id = parseId(formData.get('id'));
  if (id === null) return failure('That item was not found.');

  const supabase = await createGroceriesClient();
  const { data, error } = await supabase.from('grocery_queue').delete().eq('id', id).select('id');
  if (error) return failure(describeDbError(error, 'remove queued item'));
  if (data.length === 0) {
    return failure('That item was already added to the list, or it was removed.');
  }
  revalidatePath(PATH);
  return success('Removed.');
}

export type SendReviewResult =
  | {
      status: 'sent';
      queued: number;
      merged: number;
      skipped: number;
      /** True when a kind picked under "Not sure" could not be saved to the catalog. */
      kindNotSaved: boolean;
      /** The text to share to the Shortcut, or null when it could not be read. */
      share: { text: string; count: number; rest: number } | null;
      /** Queued (pending, claimed) and on-list lines, or null when they could not be read. */
      sync: { queued: GroceryLineRow[]; onList: GroceryLineRow[] } | null;
    }
  | { status: 'error'; message: string };

const guard = createSendGuard();

const BUSY = 'A send is already running. Wait for it to finish.';

/**
 * Send the reviewed lines (#22). The client sends only what the person
 * decided. This action reads the recipe lines and the open lines again and
 * builds the draft from them, so a change since the review (another member's
 * send, a phone claim) is seen, and a merge carries the combined amounts. It
 * refuses a second call from the same person while one runs. The page loads
 * fresh open lines after every response.
 */
export async function sendReview(raw: unknown): Promise<SendReviewResult> {
  const member = await requireRole(TAB_ROLES.groceries);
  const parsed = parseReviewInput(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  const input = parsed.value;

  const result = await guard.run(member.userId, async (): Promise<SendReviewResult> => {
    let data;
    try {
      data = await loadReview(input.recipeIds);
    } catch (error) {
      console.error('groceries: load review failed', {
        code: (error as { cause?: { code?: string } }).cause?.code,
      });
      return { status: 'error', message: 'Something went wrong. Try again.' };
    }
    if (data.recipes.length !== input.recipeIds.length) {
      return {
        status: 'error',
        message: 'A recipe was not found. It may have been deleted. Reload the page.',
      };
    }

    const plan = planSend(data.lines, data.openLines, input);
    if (!plan.build.ok) {
      return {
        status: 'error',
        message:
          plan.build.reason === 'not-sure'
            ? `Pick a kind for ${plan.build.names.join(', ')}, or untick it.`
            : 'Too many lines to send at once. Send fewer recipes.',
      };
    }
    if (plan.build.entries.length === 0) {
      return { status: 'error', message: 'Nothing is ticked to send.' };
    }

    // A basket review claims its rows in the same transaction as the send, so
    // a second phone that sends the same basket is refused (#390).
    const claimed = input.basket.length > 0;
    const sent = claimed
      ? await sendBasketLines(plan.build.entries, input.basket)
      : await sendGroceryLines(plan.build.entries);
    if (!sent.ok) return { status: 'error', message: sent.message };

    let kindNotSaved = false;
    try {
      await saveCatalogKinds(plan.catalogSaves);
    } catch (error) {
      kindNotSaved = true;
      console.error('groceries: save catalog kind failed', {
        code: (error as { cause?: { code?: string } }).cause?.code,
      });
    }
    // The recipes are sent, so they leave the basket (#390). A failure here
    // does not undo the send: the recipes stay in the basket until someone
    // takes them out.
    try {
      if (!claimed) await clearBasket(input.recipeIds);
    } catch (error) {
      console.error('groceries: clear basket failed', {
        code: (error as { cause?: { code?: string } }).cause?.code,
      });
    }
    let share: Extract<SendReviewResult, { status: 'sent' }>['share'] = null;
    let sync: Extract<SendReviewResult, { status: 'sent' }>['sync'] = null;
    try {
      const [payload, view] = await Promise.all([loadSharePayload(), loadGroceries()]);
      share = payload;
      sync = { queued: view.waiting, onList: view.onList };
    } catch (error) {
      console.error('groceries: load sync box failed', {
        code: (error as { cause?: { code?: string } }).cause?.code,
      });
    }
    revalidatePath(PATH);
    revalidatePath('/groceries/review');
    // The count on the Groceries tab sits in the layout.
    revalidatePath('/', 'layout');
    return {
      status: 'sent',
      queued: sent.queued,
      merged: sent.merged,
      skipped: sent.skipped,
      kindNotSaved,
      share,
      sync,
    };
  });
  return result ?? { status: 'error', message: BUSY };
}

const REVIEW_PATH = '/groceries/review';

/**
 * "Buy as… Always" and "Have it" (#374): set the kind on the catalog
 * ingredient, replacing the one it has. Admins and editors only. The page
 * reloads after, and the draft is built again from fresh data.
 */
export async function setKindAlways(raw: unknown): Promise<FixResult> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const parsed = parseSetKind(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  try {
    const saved = await setCatalogKind(parsed.value.canonicalIngredientId, parsed.value.kind);
    if (!saved) return { status: 'error', message: 'That ingredient was not found.' };
  } catch (error) {
    console.error('groceries: set catalog kind failed', {
      code: (error as { cause?: { code?: string } }).cause?.code,
    });
    return { status: 'error', message: 'Something went wrong. Try again.' };
  }
  revalidatePath(REVIEW_PATH);
  return { status: 'ok', message: 'Saved for next time.' };
}

/**
 * "Buy as… Just this recipe" (#374, #304): set the kind on the lines of one
 * recipe, as that line's own override. The catalog and other recipes keep
 * their kind. Admins and editors only. The page reloads after, and the draft
 * is built again from fresh data.
 */
export async function setKindForRecipe(raw: unknown): Promise<FixResult> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const parsed = parseLineKind(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  const { recipeId, lines, kind } = parsed.value;
  let result: FixResult;
  try {
    const changed = await setLineKinds(recipeId, lines, kind);
    result = lineKindResult(changed, lines.length, kind === null);
    // Nothing changed: nothing to refresh.
    if (result.status === 'error') return result;
  } catch (error) {
    console.error('groceries: set line kind failed', {
      code: (error as { cause?: { code?: string } }).cause?.code,
    });
    return { status: 'error', message: 'Something went wrong. Try again.' };
  }
  revalidatePath(REVIEW_PATH);
  revalidatePath(`/recipes/${recipeId}`);
  return result;
}

/**
 * "Remove from recipe" (#374): take one line out of its recipe through the
 * normal recipe save, and return the text for Undo. Admins and editors only.
 */
export async function removeLineFromRecipe(raw: unknown): Promise<FixResult> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const parsed = parseRemoveLine(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  const { recipeId, position, originalText } = parsed.value;
  const removed = await removeRecipeLine(recipeId, position, originalText);
  if (!removed.ok) return { status: 'error', message: removed.message };
  revalidatePath(REVIEW_PATH);
  revalidatePath(`/recipes/${recipeId}`);
  return {
    status: 'ok',
    message: 'Removed from the recipe.',
    undoText: removed.value.undoText,
    removed: removed.value.removed,
    recipeId,
  };
}

/** Undo for "Remove from recipe": save the ingredients text from before. */
export async function undoRemoveLine(raw: unknown): Promise<FixResult> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const parsed = parseRestore(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  const restored = await restoreRecipeLines(
    parsed.value.recipeId,
    parsed.value.text,
    parsed.value.removed,
  );
  if (!restored.ok) return { status: 'error', message: restored.message };
  revalidatePath(REVIEW_PATH);
  revalidatePath(`/recipes/${parsed.value.recipeId}`);
  return { status: 'ok', message: 'Put back.' };
}
