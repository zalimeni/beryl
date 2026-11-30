// Which recipes the picker offers. Pure.

import { addDays, rankOptions, type OptionCandidate, type RecipeCourse } from '@beryl/core';

export interface Offer {
  readonly id: string;
  readonly title: string;
}

export interface SuggestionCandidate extends OptionCandidate {
  readonly title: string;
  readonly courses: readonly RecipeCourse[];
}

/**
 * The suggestions for a course. Recipes in `left out` (the recipe a swap
 * replaces, the recipes in the meal, every recipe already planned in the
 * shown week) are dropped before ranking, so the list is filled from the
 * next ranked recipes and stays full after one is used. Recipes with the
 * course rank first, recipes with no course fill the places left, and other
 * courses are never offered. Fewer come back when fewer exist. With
 * `withUncoursed` false (the mains-first list, #450) only recipes with the
 * course are offered.
 */
export function chooseSuggestions(
  candidates: readonly SuggestionCandidate[],
  leftOut: ReadonlySet<string>,
  course: RecipeCourse,
  today: string,
  windowDays: number,
  count: number,
  withUncoursed = true,
): Offer[] {
  const open = candidates.filter((c) => !leftOut.has(c.id));
  const own = open.filter((c) => c.courses.includes(course));
  const uncoursed = withUncoursed ? open.filter((c) => c.courses.length === 0) : [];
  const first = rankOptions(own, today, windowDays, count);
  // rankOptions cuts its count to 3 to 5, so cut again to the places left.
  const rest = rankOptions(uncoursed, today, windowDays, count).slice(
    0,
    Math.max(0, count - first.length),
  );
  return [...first, ...rest].map(({ id, title }) => ({ id, title }));
}

/** A recipe that was planned or cooked on a day. */
export interface Dated {
  readonly recipeId: string;
  readonly on: string;
}

/** How many days of cooked meals before the leftover day are offered. */
export const LEFTOVER_COOKED_DAYS = 7;

/**
 * The recipes that can be leftovers on `day`: planned meals (not leftovers)
 * on days of the week before `day`, and meals cooked in the seven days
 * before `day`. Newest first, each recipe once. `planned` is every plan row
 * of the week that is not leftovers; `cooked` is any cooked rows. Both are
 * cut to the right days here, so callers may pass wider lists.
 */
export function leftoverRecipeIds(
  day: string,
  weekStart: string,
  planned: readonly Dated[],
  cooked: readonly Dated[],
): string[] {
  const cookedFrom = addDays(day, -LEFTOVER_COOKED_DAYS);
  const dated = [
    ...planned.filter((p) => p.on >= weekStart && p.on < day),
    ...cooked.filter((c) => c.on >= cookedFrom && c.on < day),
  ];
  // Stable sort: on the same day, planned rows keep their given order.
  dated.sort((a, b) => b.on.localeCompare(a.on));
  return [...new Set(dated.map((d) => d.recipeId))];
}

/** Keep the ids that are in `recipes`, in the order of `ids`. */
export function offersInOrder(ids: readonly string[], recipes: readonly Offer[]): Offer[] {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const offer = byId.get(id);
    return offer ? [{ id: offer.id, title: offer.title }] : [];
  });
}
