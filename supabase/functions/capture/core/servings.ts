// GENERATED from packages/core/src/recipe-import/servings.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Servings from schema.org `recipeYield`: a number, text, or a list of them.

import { isObject, own } from './json.ts';

/** The editor accepts 1 to 1000 servings. */
export const MAX_SERVINGS = 1000;

function inRange(count: number): number | null {
  return Number.isInteger(count) && count >= 1 && count <= MAX_SERVINGS ? count : null;
}

/**
 * Read servings from `recipeYield`. It takes the first whole number it finds,
 * so "4 servings", "Makes 6", and "6-8 people" give 4, 6, and 6. A list gives
 * the first element that holds a number. Returns null when there is none, or
 * when it is outside 1 to 1000.
 */
export function parseServings(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? inRange(Math.floor(value)) : null;
  if (typeof value === 'string') {
    const match = /\d+/.exec(value);
    return match ? inRange(Number(match[0])) : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = parseServings(item);
      if (found !== null) return found;
    }
    return null;
  }
  if (isObject(value))
    return parseServings(own(value, 'value') ?? own(value, 'name') ?? own(value, 'text'));
  return null;
}
