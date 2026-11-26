// Which recipes the "Add the week to groceries" button sends to the review. Pure.

import { SEND_RECIPES_LIMIT } from '@beryl/core';
import { groupMeals } from './meals';

/** The fields of a plan entry this needs. */
export interface WeekEntry {
  readonly id: string;
  readonly mealId: string | null;
  readonly recipeId: string | null;
  readonly cookedId: string | null;
}

export interface WeekRecipes {
  /** Recipe ids in plan order, at most the review step's limit. */
  readonly ids: string[];
  /** True when the week had more recipes than the review step takes. */
  readonly truncated: boolean;
}

/**
 * The recipes of the week's meals, main then extras, in plan order. A meal
 * already cooked is skipped, and a recipe counts once.
 */
export function weekRecipes(
  entries: readonly WeekEntry[],
  limit: number = SEND_RECIPES_LIMIT,
): WeekRecipes {
  const all = new Set<string>();
  for (const meal of groupMeals(entries)) {
    if (meal.main.cookedId !== null) continue;
    for (const row of [meal.main, ...meal.extras]) {
      if (row.recipeId !== null) all.add(row.recipeId);
    }
  }
  const ids = [...all];
  return { ids: ids.slice(0, limit), truncated: ids.length > limit };
}

/** The review address for the week, or null when there is nothing to add. */
export function weekGroceriesHref(entries: readonly WeekEntry[]): string | null {
  const { ids } = weekRecipes(entries);
  return ids.length === 0 ? null : `/groceries/review?recipes=${ids.join(',')}`;
}
