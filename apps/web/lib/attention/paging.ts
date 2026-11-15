// How many recipes the list shows, from the `limit` query value. Pure.

export const DEFAULT_RECIPE_LIMIT = 10;
export const RECIPE_LIMIT_STEP = 10;
export const MAX_RECIPE_LIMIT = 100;

/** A whole number from the default up to the maximum. Anything else gives the default. */
export function parseRecipeLimit(raw: string | string[] | undefined): number {
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (text === undefined || !/^\d{1,4}$/.test(text)) return DEFAULT_RECIPE_LIMIT;
  const value = Number(text);
  if (value < DEFAULT_RECIPE_LIMIT) return DEFAULT_RECIPE_LIMIT;
  return Math.min(value, MAX_RECIPE_LIMIT);
}

export function nextRecipeLimit(limit: number): number {
  return Math.min(limit + RECIPE_LIMIT_STEP, MAX_RECIPE_LIMIT);
}
