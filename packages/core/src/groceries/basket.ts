// The grocery basket (#390). Pure.
//
// "Add to groceries" puts a recipe in a basket, with its batch. The basket
// waits until a person reviews and sends it, or presses "Send now". These
// helpers shape the basket for the review, say what "Send now" does with the
// review's defaults, and word the confirmation.

import { BATCHES } from '../ingredients/scale';
import { asksStock, stockState, type StockCheck } from './stock-check';
import { groupId, SEND_RECIPES_LIMIT, type GroupChoice } from './merge-send';
import type { DraftGroup } from './combine';

/** The most recipes the basket holds: the most that the review takes. */
export const BASKET_LIMIT = SEND_RECIPES_LIMIT;

/** One recipe in the basket, with the batch it was added at. */
export interface BasketEntry {
  recipeId: string;
  batch: number;
}

export interface BasketRecipes {
  /** Recipe ids, in the order they were added, each once, at most `BASKET_LIMIT`. */
  recipeIds: string[];
  /** The batch of each recipe that is not 1, the shape the review reads. */
  batches: Record<string, number>;
}

/**
 * The recipe ids and batches for the review, from basket entries in the order
 * they were added. A repeated recipe counts once, where it first appeared,
 * at its last batch. A batch
 * that is not one of the five sizes counts as 1.
 */
export function basketRecipes(entries: readonly BasketEntry[]): BasketRecipes {
  const byRecipe = new Map<string, number>();
  for (const e of entries) byRecipe.set(e.recipeId, BATCHES.includes(e.batch) ? e.batch : 1);
  const recipeIds = [...byRecipe.keys()].slice(0, BASKET_LIMIT);
  const batches: Record<string, number> = Object.create(null);
  for (const id of recipeIds) {
    const batch = byRecipe.get(id) as number;
    if (batch !== 1) batches[id] = batch;
  }
  return { recipeIds, batches };
}

/**
 * The tick that a kept stock answer gives each group (#376): "Have it"
 * unticks, "Need it" ticks, and a group with no kept answer, or an answer
 * old enough to ask again, has no entry. The same rule as the review page.
 */
export function stockTicks(
  draft: readonly DraftGroup[],
  checks: Readonly<Record<string, StockCheck | undefined>>,
  now: Date,
  intervalDays: number | null | undefined,
  timeZone: string | null | undefined,
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const g of draft) {
    if (!g.key.startsWith('c:')) continue;
    const check = checks[g.key.slice(2)];
    if (!asksStock(g.buyAs, check)) continue;
    const state = stockState(check, now, intervalDays, timeZone);
    if (state.status === 'answered') out[groupId(g)] = !state.have;
  }
  return out;
}

export interface SendNowDefaults {
  /** What the review would send with nothing changed. */
  choices: Record<string, GroupChoice>;
  /**
   * Ticked groups with no kind yet ("Not sure"). They are sent by name only,
   * as `whole` lines with no amount, and the kind is not saved to the
   * catalog. Leaving them out would lose an ingredient with no sign.
   */
  noKind: DraftGroup[];
}

/**
 * The review's defaults, for "Send now" (#390) and for the count in the
 * confirmation: a group is ticked as the review ticks it. Pantry items are
 * unticked, an item already on the list is unticked, and a kept stock answer
 * ("Have it" or "Need it") decides its group. Nothing includes a pantry
 * amount, and no amount text is edited.
 */
export function sendNowDefaults(
  draft: readonly DraftGroup[],
  ticks: Readonly<Record<string, boolean | undefined>> = {},
): SendNowDefaults {
  const choices: Record<string, GroupChoice> = {};
  const noKind: DraftGroup[] = [];
  for (const g of draft) {
    const id = groupId(g);
    const ticked = ticks[id] ?? g.ticked;
    choices[id] = { ticked, includeAmount: false, amountText: null };
    if (ticked && g.buyAs === null) noKind.push(g);
  }
  return { choices, noKind };
}

/** How many lines "Send now" would send for a draft: the groups it ticks. */
export function defaultLineCount(
  draft: readonly DraftGroup[],
  ticks: Readonly<Record<string, boolean | undefined>> = {},
): number {
  return draft.filter((g) => ticks[groupId(g)] ?? g.ticked).length;
}

/**
 * The one plain line of the confirmation: "Added 8 items from Chilli". With
 * several recipes it counts them: "Added 12 items from 5 recipes".
 */
export function addedText(items: number, recipeTitles: readonly string[]): string {
  const from =
    recipeTitles.length === 1 ? (recipeTitles[0] as string) : count(recipeTitles.length, 'recipe');
  return items === 0
    ? `Added ${from}. Nothing to buy for it by default.`
    : `Added ${count(items, 'item')} from ${from}`;
}

function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
