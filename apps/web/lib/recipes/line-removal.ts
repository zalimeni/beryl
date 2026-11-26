// Take one ingredient line out of a recipe, through the editor's own path. Pure.
//
// The editor saves the ingredients textarea, so removing a line is the same
// text without that line. The review step builds that text here and saves it
// through `saveRecipe`, like any other save.

import { ingredientsToText, type StoredLine } from './ingredients-text';
import type { RecipeRow } from './types';
import { joinSteps } from './steps';
import type { RecipeInput } from './validate';

/** The longest ingredients text that the review step will save back. */
export const MAX_RESTORE_TEXT = 20000;

export type RemovalPlan =
  { ok: true; remaining: string; before: string } | { ok: false; reason: 'not-found' | 'changed' };

/**
 * The ingredients text without the line at `position`, and the text before
 * the removal (for Undo). The line must still read as `expectedText`: a page
 * that is out of date must not remove a different line.
 */
export function planLineRemoval(
  lines: readonly StoredLine[],
  position: number,
  expectedText: string,
): RemovalPlan {
  const target = lines.find((l) => l.position === position);
  if (!target) return { ok: false, reason: 'not-found' };
  if (target.original_text !== expectedText) return { ok: false, reason: 'changed' };
  return {
    ok: true,
    remaining: ingredientsToText(lines.filter((l) => l.position !== position)),
    before: ingredientsToText(lines),
  };
}

/** The editor's input for a stored recipe, with the given ingredients text. */
export function recipeToInput(row: RecipeRow, ingredients: string): RecipeInput {
  return {
    title: row.title,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    servings: row.servings,
    activeMinutes: row.active_minutes,
    unattendedMinutes: row.unattended_minutes,
    role: row.role,
    status: row.status,
    rating: row.rating,
    notes: row.notes,
    ingredients,
    steps: joinSteps(row.steps),
    tags: row.tags,
    courses: row.courses,
    excludeFromFixtures: row.exclude_from_fixtures,
  };
}
