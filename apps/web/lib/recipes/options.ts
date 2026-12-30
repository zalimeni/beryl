// Fixed choices for recipe fields, with their labels. Pure, so it can be
// imported from server and client code.

import { RECIPE_COURSES } from '@beryl/core';
import type { RecipeCourse, RecipeRole, RecipeStatus, StoredStatus } from './types';

export const RECIPE_STATUSES = ['to_try', 'keep'] as const satisfies readonly RecipeStatus[];
export const RECIPE_ROLES = ['prep', 'quick', 'either'] as const satisfies readonly RecipeRole[];

// Fails to compile if the database enum gains a value these lists lack.
type UnlistedStatus = Exclude<RecipeStatus, (typeof RECIPE_STATUSES)[number]>;
type UnlistedRole = Exclude<RecipeRole, (typeof RECIPE_ROLES)[number]>;
export const ALL_OPTIONS_LISTED: [UnlistedStatus | UnlistedRole] extends [never] ? true : false =
  true;

/** A stored status as one the app knows. No stored row is `retired`. */
export function recipeStatus(stored: StoredStatus): RecipeStatus {
  return stored === 'retired' ? 'to_try' : stored;
}

export const STATUS_LABELS: Readonly<Record<RecipeStatus, string>> = {
  to_try: 'To try',
  keep: 'Keep',
};

export const ROLE_LABELS: Readonly<Record<RecipeRole, string>> = {
  prep: 'Prep',
  quick: 'Quick',
  either: 'Either',
};

// Fails to compile if the database enum and the core list of courses differ.
type CourseListMismatch =
  | Exclude<RecipeCourse, (typeof RECIPE_COURSES)[number]>
  | Exclude<(typeof RECIPE_COURSES)[number], RecipeCourse>;
export const COURSES_MATCH_DATABASE: [CourseListMismatch] extends [never] ? true : false = true;

/** The courses in the order they are shown. */
export { RECIPE_COURSES };

export const COURSE_LABELS: Readonly<Record<RecipeCourse, string>> = {
  main: 'Main',
  side: 'Side',
  dessert: 'Dessert',
  breakfast: 'Breakfast',
  baking: 'Baking',
  snack: 'Snack',
  drink: 'Drink',
  component: 'Component',
};

export const DEFAULT_STATUS: RecipeStatus = 'to_try';
export const DEFAULT_ROLE: RecipeRole = 'either';

export function isRecipeStatus(value: unknown): value is RecipeStatus {
  return typeof value === 'string' && (RECIPE_STATUSES as readonly string[]).includes(value);
}

export function isRecipeRole(value: unknown): value is RecipeRole {
  return typeof value === 'string' && (RECIPE_ROLES as readonly string[]).includes(value);
}

export function isRecipeCourse(value: unknown): value is RecipeCourse {
  return typeof value === 'string' && (RECIPE_COURSES as readonly string[]).includes(value);
}
