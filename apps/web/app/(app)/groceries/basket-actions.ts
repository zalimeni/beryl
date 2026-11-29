'use server';

import { revalidatePath } from 'next/cache';
import {
  addedText,
  basketRecipes,
  buildGroceryDraft,
  defaultLineCount,
  heldLines,
  sendNowDefaults,
  stockTicks,
  type BasketEntry,
  type DraftGroup,
} from '@beryl/core';
import { requireRole } from '../../../lib/auth/session';
import {
  addToBasket as addEntries,
  loadBasket,
  sendBasketLines,
  type BasketRow,
  removeFromBasket as removeEntry,
} from '../../../lib/groceries/basket';
import { parseBasketAdd, parseBasketRecipeId } from '../../../lib/groceries/basket-input';
import { loadReview } from '../../../lib/groceries/review';
import { applyBatches, applyPicks, planSend } from '../../../lib/groceries/review-input';
import { loadReviewStock } from '../../../lib/groceries/review-stock';
import { createSendGuard } from '../../../lib/groceries/send-guard';
import { loadSharePayload } from '../../../lib/groceries/share';
import { TAB_ROLES } from '../../../lib/nav/tabs';

/** The count on the Groceries tab sits in the layout, so refresh from the root. */
function refreshBasket(): void {
  revalidatePath('/', 'layout');
  revalidatePath('/groceries/review');
}

const logCode = (what: string, error: unknown) =>
  console.error(`groceries: ${what} failed`, {
    code: (error as { cause?: { code?: string } }).cause?.code,
  });

const SOMETHING_WRONG = 'Something went wrong. Try again.';

export type AddToBasketResult =
  | {
      status: 'added';
      /** "Added 8 items from Chilli". */
      text: string;
      /** Recipes in the basket now. */
      basketCount: number;
    }
  | { status: 'error'; message: string };

/**
 * What the lines of these recipes come to by default: the groups that "Send
 * now" would send, plus the flagged lines that it adds as written. Null when
 * the recipes could not be read: the add itself has still happened.
 */
async function itemsFor(
  entries: readonly BasketEntry[],
): Promise<{ items: number; titles: string[] } | null> {
  try {
    const { recipeIds, batches } = basketRecipes(entries);
    const data = await loadReview(recipeIds);
    const lines = applyBatches(data.lines, batches);
    const draft = buildGroceryDraft(lines, data.openLines);
    const now = new Date();
    const stock = await loadReviewStock(
      data.lines.flatMap((l) => (l.canonicalIngredientId ? [l.canonicalIngredientId] : [])),
      now,
    );
    const ticks = stockTicks(draft, stock.checks, now, stock.intervalDays, stock.timeZone);
    return {
      items: defaultLineCount(draft, ticks) + heldLines(lines).length,
      titles: data.recipes.map((r) => r.title),
    };
  } catch (error) {
    logCode('count basket items', error);
    return null;
  }
}

/**
 * "Add to groceries" and "Add the week to groceries" (#390): put recipes in
 * the household's basket, each with its batch. A recipe already there takes
 * the new batch. Nothing is sent. The reply carries the confirmation line.
 */
export async function addToBasket(raw: unknown): Promise<AddToBasketResult> {
  await requireRole(TAB_ROLES.groceries);
  const parsed = parseBasketAdd(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };

  let added;
  try {
    added = await addEntries(parsed.entries);
  } catch (error) {
    logCode('add to basket', error);
    return { status: 'error', message: SOMETHING_WRONG };
  }
  if (!added.ok) {
    return {
      status: 'error',
      message:
        added.reason === 'full'
          ? 'The basket is full. Review and send it first.'
          : 'A recipe was not found. It may have been deleted. Reload the page.',
    };
  }
  refreshBasket();
  const counted = await itemsFor(parsed.entries);
  return {
    status: 'added',
    text: counted ? addedText(counted.items, counted.titles) : 'Added to the basket',
    basketCount: added.total,
  };
}

export type BasketActionResult = { status: 'ok' } | { status: 'error'; message: string };

/** Take one recipe out of the basket, from the review step. */
export async function takeOutOfBasket(raw: unknown): Promise<BasketActionResult> {
  await requireRole(TAB_ROLES.groceries);
  const recipeId = parseBasketRecipeId(raw);
  if (recipeId === null) return { status: 'error', message: 'That recipe was not found.' };
  try {
    await removeEntry(recipeId);
  } catch (error) {
    logCode('remove from basket', error);
    return { status: 'error', message: SOMETHING_WRONG };
  }
  refreshBasket();
  return { status: 'ok' };
}

export type SendBasketResult =
  | {
      status: 'sent';
      queued: number;
      merged: number;
      skipped: number;
      /** Lines with no kind yet that went by name only. */
      byName: number;
      /** The text to share to the Shortcut, or null when it could not be read. */
      share: { text: string; count: number; rest: number } | null;
    }
  | { status: 'error'; message: string };

const guard = createSendGuard();
const BUSY = 'A send is already running. Wait for it to finish.';

/**
 * "Send now" from the confirmation (#390): send the whole basket with the
 * review's defaults, through the same path as the review step (`planSend`),
 * sent with `grocery_basket_send`, which claims the basket rows and calls
 * `grocery_queue_send` in one transaction.
 *
 * The defaults are those of the review with nothing changed: pantry items
 * unticked, a kept stock answer decides its item, and nothing includes a
 * pantry amount or edits an amount. Two cases the review would stop on:
 *
 * - An item with no kind yet ("Not sure") goes by name only, as a `whole`
 *   line with no amount. It is not saved to the catalog. Leaving it out
 *   would lose an ingredient with no sign.
 * - A flagged line that a batch cannot scale goes as written, with the batch
 *   (`bunch of asparagus • x2`), the same as "Add as written".
 *
 * A second phone that sends the same basket is refused. The reply carries
 * the share text, so the press of "Send now" on the page can open the
 * share sheet.
 */
export async function sendBasketNow(): Promise<SendBasketResult> {
  const member = await requireRole(TAB_ROLES.groceries);
  const result = await guard.run(member.userId, async (): Promise<SendBasketResult> => {
    let entries: BasketRow[];
    let data;
    try {
      entries = await loadBasket();
      if (entries.length === 0) return { status: 'error', message: 'The basket is empty.' };
      data = await loadReview(basketRecipes(entries).recipeIds);
    } catch (error) {
      logCode('load basket', error);
      return { status: 'error', message: SOMETHING_WRONG };
    }
    const { recipeIds, batches } = basketRecipes(entries);
    if (data.recipes.length !== recipeIds.length) {
      return {
        status: 'error',
        message: 'A recipe was not found. It may have been deleted. Reload the page.',
      };
    }

    let plan;
    let byName = 0;
    try {
      const now = new Date();
      const stock = await loadReviewStock(
        data.lines.flatMap((l) => (l.canonicalIngredientId ? [l.canonicalIngredientId] : [])),
        now,
      );
      // Without the stock answers the defaults could send items that the
      // household has. Refuse, and keep the basket.
      if (stock.readFailed) {
        return { status: 'error', message: 'The stock answers could not be read. Try again.' };
      }
      const batched = applyBatches(data.lines, batches);
      const ticksOf = (draft: readonly DraftGroup[]) =>
        stockTicks(draft, stock.checks, now, stock.intervalDays, stock.timeZone);

      // Items with no kind go by name: pick "whole" for each of their lines.
      const first = buildGroceryDraft(batched, data.openLines);
      const noKind = sendNowDefaults(first, ticksOf(first)).noKind;
      byName = noKind.length;
      const picks = noKind.flatMap((g) => g.sources.map((s) => ({ ...s, kind: 'whole' as const })));
      const draft = buildGroceryDraft(applyPicks(batched, picks), data.openLines);
      plan = planSend(data.lines, data.openLines, {
        picks,
        choices: sendNowDefaults(draft, ticksOf(draft)).choices,
        batches,
        asWritten: heldLines(batched).map((l) => ({ recipeId: l.recipeId, position: l.position })),
      });
    } catch (error) {
      logCode('plan send now', error);
      return { status: 'error', message: SOMETHING_WRONG };
    }
    if (!plan.build.ok) {
      return {
        status: 'error',
        message:
          plan.build.reason === 'too-many'
            ? 'Too many lines to send at once. Review the basket and send fewer recipes.'
            : SOMETHING_WRONG,
      };
    }
    if (plan.build.entries.length === 0) {
      return {
        status: 'error',
        message: 'Nothing to send by default. Open the review to tick items.',
      };
    }

    // The basket rows are claimed in the same transaction as the send, so a
    // second phone that sends the same basket is refused and nothing is
    // queued twice.
    const sent = await sendBasketLines(
      plan.build.entries,
      entries.map((e) => ({ id: e.id, batch: e.batch })),
    );
    if (!sent.ok) return { status: 'error', message: sent.message };
    let share: Extract<SendBasketResult, { status: 'sent' }>['share'] = null;
    try {
      share = await loadSharePayload();
    } catch (error) {
      logCode('load share text', error);
    }
    revalidatePath('/groceries');
    refreshBasket();
    return {
      status: 'sent',
      queued: sent.queued,
      merged: sent.merged,
      skipped: sent.skipped,
      byName,
      share,
    };
  });
  return result ?? { status: 'error', message: BUSY };
}
