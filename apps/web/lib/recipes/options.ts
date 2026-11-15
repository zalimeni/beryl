// Fixed choices for recipe fields, with their labels. Pure, so it can be
// imported from server and client code.

import type { RecipeRole, RecipeStatus } from '../supabase/types/recipes';

export const RECIPE_STATUSES = [
  'to_try',
  'keep',
  'retired',
] as const satisfies readonly RecipeStatus[];
export const RECIPE_ROLES = ['prep', 'quick', 'either'] as const satisfies readonly RecipeRole[];

// Fails to compile if the database enum gains a value these lists lack.
type UnlistedStatus = Exclude<RecipeStatus, (typeof RECIPE_STATUSES)[number]>;
type UnlistedRole = Exclude<RecipeRole, (typeof RECIPE_ROLES)[number]>;
export const ALL_OPTIONS_LISTED: [UnlistedStatus | UnlistedRole] extends [never] ? true : false =
  true;

export const STATUS_LABELS: Readonly<Record<RecipeStatus, string>> = {
  to_try: 'To try',
  keep: 'Keep',
  retired: 'Retired',
};

export const ROLE_LABELS: Readonly<Record<RecipeRole, string>> = {
  prep: 'Prep',
  quick: 'Quick',
  either: 'Either',
};

export const RATINGS = [1, 2, 3, 4, 5] as const;

export const DEFAULT_STATUS: RecipeStatus = 'to_try';
export const DEFAULT_ROLE: RecipeRole = 'either';

export function isRecipeStatus(value: unknown): value is RecipeStatus {
  return typeof value === 'string' && (RECIPE_STATUSES as readonly string[]).includes(value);
}

export function isRecipeRole(value: unknown): value is RecipeRole {
  return typeof value === 'string' && (RECIPE_ROLES as readonly string[]).includes(value);
}
