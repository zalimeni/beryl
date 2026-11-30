// The "Yesterday" row on today's card (#446). Pure.

import { isCountedMeal } from './meals';

/** The part of a plan row the check needs. */
export interface YesterdayCandidate {
  readonly id: string;
  readonly plannedOn: string;
  readonly mealId: string | null;
  readonly recipeId: string | null;
  readonly slot: string;
  readonly cookedId: string | null;
  readonly recipeTitle: string;
}

/**
 * The meals planned on `yesterday` that nobody marked: a recipe main, of a
 * kind that can be cooked (a weeknight meal, a prep session, or Frozen with a
 * recipe), with no cooked row. Leftovers, notes (Day off, free text) and
 * extras never ask. Kept in the order given.
 */
export function yesterdayUnmarked<T extends YesterdayCandidate>(
  entries: readonly T[],
  yesterday: string,
): T[] {
  return entries.filter(
    (entry) => entry.plannedOn === yesterday && isCountedMeal(entry) && entry.cookedId === null,
  );
}

/** Where the device remembers the meals answered with Didn't. */
export const DIDNT_STORAGE_KEY = 'beryl:plan-didnt';

/** How many answered meals the device keeps. Older ones are long past. */
export const DIDNT_KEEP = 30;

/** Read the stored ids. Anything that is not a list of text is an empty list. */
export function parseDidnt(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Add an id to the stored list, newest last, cut to the newest `DIDNT_KEEP`. */
export function addDidnt(current: readonly string[], id: string): string[] {
  return [...current.filter((existing) => existing !== id), id].slice(-DIDNT_KEEP);
}
