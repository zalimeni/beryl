// Which recipes the "Add the week to groceries" button sends to the review. Pure.

import { SEND_RECIPES_LIMIT } from '@beryl/core';
import { groupMeals } from './meals';
import type { PlanSlot } from './options';

/** The fields of a plan entry this needs. */
export interface WeekEntry {
  readonly id: string;
  readonly mealId: string | null;
  readonly recipeId: string | null;
  readonly cookedId: string | null;
  /** The kind of meal. A Frozen or Leftovers meal is never shopped for. */
  readonly slot: PlanSlot;
  /** The day, `YYYY-MM-DD`. */
  readonly plannedOn: string;
  /** How many times the meal is made (#381). Absent means 1. */
  readonly batch?: number;
}

export interface WeekRecipes {
  /** Recipe ids in plan order, at most the review step's limit. */
  readonly ids: string[];
  /** True when the week had more recipes than the review step takes. */
  readonly truncated: boolean;
}

/**
 * Whether a meal's main means shopping (#438). Not when it is cooked, when it
 * is Frozen (already made) or Leftovers (from a meal already on the list), or
 * when its day is before `today` (the household's today, as the plan page
 * works it out): a past meal that was not cooked is not a reason to shop.
 */
function needsShopping(main: WeekEntry, today: string): boolean {
  if (main.cookedId !== null) return false;
  if (main.slot === 'frozen' || main.slot === 'leftovers') return false;
  return main.plannedOn >= today;
}

/**
 * The recipes of the week's meals, main then extras, in plan order. A meal
 * that does not need shopping (above) is skipped with its extras, and a
 * recipe counts once.
 */
export function weekRecipes(
  entries: readonly WeekEntry[],
  today: string,
  limit: number = SEND_RECIPES_LIMIT,
): WeekRecipes {
  const all = new Set<string>();
  for (const meal of groupMeals(entries)) {
    if (!needsShopping(meal.main, today)) continue;
    for (const row of [meal.main, ...meal.extras]) {
      if (row.recipeId !== null) all.add(row.recipeId);
    }
  }
  const ids = [...all];
  return { ids: ids.slice(0, limit), truncated: ids.length > limit };
}

/**
 * The batch of each recipe in `ids` that is not 1. A recipe that is planned
 * more than once counts once (above), at its largest batch, so a bigger
 * batch is never cut short.
 */
export function weekBatches(
  entries: readonly WeekEntry[],
  ids: readonly string[],
  today: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const meal of groupMeals(entries)) {
    if (!needsShopping(meal.main, today)) continue;
    for (const row of [meal.main, ...meal.extras]) {
      if (row.recipeId === null || !ids.includes(row.recipeId)) continue;
      const batch = row.batch ?? 1;
      out[row.recipeId] = Math.max(out[row.recipeId] ?? batch, batch);
    }
  }
  for (const id of Object.keys(out)) if (out[id] === 1) delete out[id];
  return out;
}

/** The week's recipes as basket entries, each with its batch (1 when it has none). */
export function weekBasketEntries(
  ids: readonly string[],
  batches: Readonly<Record<string, number>>,
): { recipeId: string; batch: number }[] {
  return ids.map((recipeId) => ({ recipeId, batch: batches[recipeId] ?? 1 }));
}

/** The review address for some recipes and their batches. */
export function reviewHref(
  ids: readonly string[],
  batches: Readonly<Record<string, number>>,
): string {
  const param = ids
    .filter((id) => (batches[id] ?? 1) !== 1)
    .map((id) => `${id}:${batches[id]}`)
    .join(',');
  return `/groceries/review?recipes=${ids.join(',')}${param === '' ? '' : `&batch=${param}`}`;
}

/** The review address for the week, or null when there is nothing to add. */
export function weekGroceriesHref(entries: readonly WeekEntry[], today: string): string | null {
  const { ids } = weekRecipes(entries, today);
  return ids.length === 0 ? null : reviewHref(ids, weekBatches(entries, ids, today));
}
