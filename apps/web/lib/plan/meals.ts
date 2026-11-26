// Meals on the plan: a main with its extras. Pure.

import type { RecipeCourse } from '@beryl/core';

/** What a picker adds: a meal (a main), a side, or a dessert. */
export type PickKind = 'main' | 'side' | 'dessert';

export const EXTRA_KINDS = ['side', 'dessert'] as const satisfies readonly PickKind[];
export type ExtraKind = (typeof EXTRA_KINDS)[number];

export function isExtraKind(value: unknown): value is ExtraKind {
  return typeof value === 'string' && (EXTRA_KINDS as readonly string[]).includes(value);
}

/** A row that is a main when `mealId` is null, an extra of that meal otherwise. */
export interface MealRow {
  readonly id: string;
  readonly mealId: string | null;
}

export interface Meal<T extends MealRow> {
  readonly main: T;
  readonly extras: readonly T[];
}

/**
 * Group a day's rows into meals, keeping the order given. An extra whose
 * main is not in the list is left out: the database does not allow one, so
 * it can only mean the main is outside the query.
 */
export function groupMeals<T extends MealRow>(rows: readonly T[]): Meal<T>[] {
  const extrasOf = new Map<string, T[]>();
  for (const row of rows) {
    if (row.mealId === null) continue;
    extrasOf.set(row.mealId, [...(extrasOf.get(row.mealId) ?? []), row]);
  }
  return rows
    .filter((row) => row.mealId === null)
    .map((main) => ({ main, extras: extrasOf.get(main.id) ?? [] }));
}

/**
 * Put recipes in the order a picker shows them. Recipes with the wanted
 * course come first, then recipes with no course, then the rest. Each group
 * keeps the order it came in.
 */
export function orderByCourse<T extends { readonly courses: readonly RecipeCourse[] }>(
  recipes: readonly T[],
  course: RecipeCourse,
): T[] {
  const tier = (recipe: T) =>
    recipe.courses.includes(course) ? 0 : recipe.courses.length === 0 ? 1 : 2;
  return recipes
    .map((recipe, index) => ({ recipe, index, tier: tier(recipe) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map(({ recipe }) => recipe);
}

/** The course a picker kind looks for. */
export function courseForKind(kind: PickKind): RecipeCourse {
  return kind;
}

/** A short label for an extra, from its recipe's courses. Null when it is neither. */
export function extraLabel(courses: readonly RecipeCourse[]): string | null {
  if (courses.includes('dessert')) return 'Dessert';
  if (courses.includes('side')) return 'Side';
  return null;
}

const EXTRA_ORDER: readonly RecipeCourse[] = ['side', 'dessert'];

/** Sort key for an extra: sides, then desserts, then the rest. */
export function extraRank(courses: readonly RecipeCourse[]): number {
  const found = EXTRA_ORDER.findIndex((course) => courses.includes(course));
  return found === -1 ? EXTRA_ORDER.length : found;
}

/** The message when a planned recipe cannot be removed, or null when it can. */
export function removeRefusal(entry: { readonly cookedId: string | null }): string | null {
  return entry.cookedId === null ? null : 'Undo cooked first.';
}

/** The message when an extra cannot be added to this row, or null when it can. */
export function addExtraRefusal(
  main: {
    readonly mealId: string | null;
    readonly cookedId: string | null;
    readonly recipeId: string | null;
  } | null,
): string | null {
  if (main === null || main.mealId !== null) {
    return 'That meal is no longer on the plan. Reload the page to see the latest.';
  }
  // Sides and desserts go with a recipe, not a note.
  if (main.recipeId === null) return 'A side or dessert goes with a recipe, not a note.';
  return main.cookedId === null ? null : 'Undo cooked first.';
}

/**
 * A plan row that counts in plan versus actual: a recipe main that is not
 * Leftovers. Extras, notes, and Leftovers are neither planned nor missed
 * cooking.
 */
export function isCountedMeal(entry: {
  readonly mealId: string | null;
  readonly recipeId: string | null;
  readonly slot: string;
}): boolean {
  return entry.mealId === null && entry.recipeId !== null && entry.slot !== 'leftovers';
}

/** True when a plan entry can be marked cooked: a recipe that is not Leftovers. */
export function canBeCooked(entry: {
  readonly recipeId: string | null;
  readonly slot: string;
}): boolean {
  return entry.recipeId !== null && entry.slot !== 'leftovers';
}

/**
 * The reason a planned meal cannot have a batch (#381), or null when it can: a recipe main that is
 * cooked as a prep session or a weeknight meal. A note, Leftovers, and Frozen
 * stay at 1, and the database refuses anything else.
 */
export function batchRefusal(entry: {
  readonly recipeId: string | null;
  readonly mealId: string | null;
  readonly slot: string;
  readonly cookedId: string | null;
}): string | null {
  if (entry.recipeId === null) return 'A note has no batch.';
  if (entry.mealId !== null) return 'A side or dessert takes the batch of its meal.';
  if (entry.slot !== 'prep_session' && entry.slot !== 'weeknight_meal') {
    return 'Leftovers and frozen meals have no batch.';
  }
  if (entry.cookedId !== null) return 'That meal is already cooked. Undo cooked to change it.';
  return null;
}

export function canHaveBatch(entry: Parameters<typeof batchRefusal>[0]): boolean {
  return batchRefusal(entry) === null;
}
