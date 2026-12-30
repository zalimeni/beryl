// Take one ingredient line out of a recipe, through the editor's own path. Pure.
//
// The editor saves the ingredients textarea, so removing a line is the same
// text without that line. The review step builds that text here and saves it
// through `saveRecipe`, like any other save.

import { recipeStatus } from './options';
import { lineOverrides, type BuyAsKind, type LineOverride } from './buy-as-overrides';
import { ingredientsToText, type StoredLine } from './ingredients-text';
import type { RecipeRow } from './types';
import { joinSteps } from './steps';
import type { RecipeInput } from './validate';

/** The longest ingredients text that the review step will save back. */
export const MAX_RESTORE_TEXT = 20000;

/** A stored line with its optional buy-as override (#304). */
export type KindedLine = StoredLine & { buy_as: BuyAsKind | null };

export type RemovalPlan =
  | {
      ok: true;
      remaining: string;
      before: string;
      /** The removed line's own kind, for Undo. */
      removedBuyAs: BuyAsKind | null;
      /**
       * The overrides of the lines that stay, keyed by their new places. The
       * save sends these, so a line that moves up under identical text keeps
       * its own kind and not the removed line's.
       */
      overrides: LineOverride[];
    }
  | { ok: false; reason: 'not-found' | 'changed' };

/** The line that Undo puts back: where it sat, what it read, and its kind. */
export interface RemovedLine {
  position: number;
  originalText: string;
  buyAs: BuyAsKind | null;
}

/**
 * The overrides to send when a removed line is put back. `current` are the
 * lines as they are now (the removal already happened), so every line from
 * the removed place on moves down one, and the removed line goes in with its
 * own kind. Every line gets its own kind, so identical lines do not swap.
 */
export function overridesAfterUndo(
  current: readonly KindedLine[],
  removed: RemovedLine,
): LineOverride[] {
  const shifted = current.map((l) =>
    l.position >= removed.position ? { ...l, position: l.position + 1 } : l,
  );
  return lineOverrides([
    ...shifted,
    {
      position: removed.position,
      original_text: removed.originalText,
      buy_as: removed.buyAs,
    },
  ]);
}

/**
 * The ingredients text without the line at `position`, and the text before
 * the removal (for Undo). The line must still read as `expectedText`: a page
 * that is out of date must not remove a different line.
 */
export function planLineRemoval(
  lines: readonly KindedLine[],
  position: number,
  expectedText: string,
): RemovalPlan {
  const target = lines.find((l) => l.position === position);
  if (!target) return { ok: false, reason: 'not-found' };
  if (target.original_text !== expectedText) return { ok: false, reason: 'changed' };
  const rest = lines.filter((l) => l.position !== position);
  return {
    ok: true,
    remaining: ingredientsToText(rest),
    before: ingredientsToText(lines),
    removedBuyAs: target.buy_as,
    overrides: lineOverrides(rest),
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
    status: recipeStatus(row.status),
    notes: row.notes,
    ingredients,
    steps: joinSteps(row.steps),
    tags: row.tags,
    courses: row.courses,
    excludeFromFixtures: row.exclude_from_fixtures,
  };
}
