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
