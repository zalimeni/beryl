// Counts and sentences for a Paprika import. Pure.

import { VOICE } from '../voice/phrases';

/** An edited recipe that the import found again and left alone, for the review step. */
export interface AskedRecipe {
  /** Its place in the file, so the file can be read again for it. */
  position: number;
  recipeId: string;
  /** The saved recipe's title. */
  title: string;
}

/** A recipe that was saved and may take a picture from the file. */
export interface PhotoTarget {
  position: number;
  recipeId: string;
}

/** What the server reports for one batch. */
export interface BatchOutcome {
  /** New recipes saved. */
  imported: number;
  /** Saved recipes that were not edited, replaced from the file. */
  replaced: number;
  /** Saved recipes that already held the file's values, so nothing was written. */
  unchanged: number;
  /** Edited recipes left as they were, until the person chooses. */
  kept: number;
  /** Skipped: repeated in the file, or more than one saved recipe matched. */
  skipped: number;
  failed: number;
  /** Imported or replaced recipes that have at least one ingredient line to check. */
  needCheck: number;
  /** Imported or replaced recipes with a warning, such as no readable time. */
  withWarnings: number;
  asked: AskedRecipe[];
  photos: PhotoTarget[];
}

/** The counts of a batch, without the lists. */
export type BatchResult = Omit<BatchOutcome, 'asked' | 'photos'>;

export interface Totals extends BatchResult {
  /** Recipes the file lists. */
  total: number;
  /** Recipes sent and answered so far. */
  processed: number;
  /** Pictures added from the file. */
  photosAdded: number;
  /** Pictures in the file that could not be added. */
  photosFailed: number;
}

export type Outcome = 'done' | 'cancelled' | 'interrupted';

export const emptyTotals = (total: number): Totals => ({
  total,
  processed: 0,
  imported: 0,
  replaced: 0,
  unchanged: 0,
  kept: 0,
  skipped: 0,
  photosAdded: 0,
  photosFailed: 0,
  failed: 0,
  needCheck: 0,
  withWarnings: 0,
});

/** Add one answered batch of `size` recipes. */
export function addBatchResult(totals: Totals, result: BatchResult, size: number): Totals {
  return {
    total: totals.total,
    processed: Math.min(totals.total, totals.processed + size),
    imported: totals.imported + result.imported,
    replaced: totals.replaced + result.replaced,
    unchanged: totals.unchanged + result.unchanged,
    kept: totals.kept + result.kept,
    photosAdded: totals.photosAdded,
    photosFailed: totals.photosFailed,
    skipped: totals.skipped + result.skipped,
    failed: totals.failed + result.failed,
    needCheck: totals.needCheck + result.needCheck,
    withWarnings: totals.withWarnings + result.withWarnings,
  };
}

const recipes = (count: number): string => `${count} ${count === 1 ? 'recipe' : 'recipes'}`;

/** "Importing 40 of 312". */
export function progressText(done: number, total: number): string {
  return `Importing ${done} of ${total}`;
}

/** The headline of the finished summary, in the house voice (docs/voice.md). */
export function headline(outcome: Outcome): string {
  switch (outcome) {
    case 'done':
      return VOICE.importDone;
    case 'cancelled':
      return 'Stopped, just as you asked. What came across is kept.';
    case 'interrupted':
      return `${VOICE.notToWorry} That stopped before the end, but what came across is kept. Run it again to finish. Nothing is added twice.`;
  }
}

/** The facts of the finished summary, in plain words. Lines with a zero are left out, except the first. */
export function summaryLines(totals: Totals): string[] {
  const lines = [`New: ${recipes(totals.imported)}.`];
  if (totals.replaced > 0) lines.push(`Replaced from the file: ${recipes(totals.replaced)}.`);
  if (totals.unchanged > 0) lines.push(`Already up to date: ${recipes(totals.unchanged)}.`);
  if (totals.kept > 0)
    lines.push(
      `Kept, because you edited ${totals.kept === 1 ? 'it' : 'them'}: ${recipes(totals.kept)}.`,
    );
  if (totals.skipped > 0) {
    lines.push(
      `Skipped ${totals.skipped} repeated in the file, or matching more than one saved recipe.`,
    );
  }
  if (totals.photosAdded > 0)
    lines.push(
      `${totals.photosAdded === 1 ? '1 picture' : `${totals.photosAdded} pictures`} added.`,
    );
  if (totals.photosFailed > 0) {
    lines.push(
      `${totals.photosFailed === 1 ? '1 picture' : `${totals.photosFailed} pictures`} could not be added.`,
    );
  }
  if (totals.failed > 0) {
    lines.push(`${recipes(totals.failed)} did not import. They are in the To fix list.`);
  }
  if (totals.needCheck > 0) {
    lines.push(`${recipes(totals.needCheck)} imported with ingredient lines to check.`);
  }
  if (totals.withWarnings > 0) {
    lines.push(`${recipes(totals.withWarnings)} had warnings, such as no readable time.`);
  }
  const unseen = totals.total - totals.processed;
  if (unseen > 0)
    lines.push(`${recipes(unseen)} in the file ${unseen === 1 ? 'was' : 'were'} not reached.`);
  return lines;
}

/**
 * The cook's pose for a finished import summary, or `null` for none. A run that
 * stopped early or had failures is `worried`. A clean finish is `thumbs-up`. A
 * run the person cancelled gets no picture.
 */
export function outcomePose(outcome: Outcome, failed: number): 'worried' | 'thumbs-up' | null {
  if (outcome === 'interrupted' || failed > 0) return 'worried';
  return outcome === 'done' ? 'thumbs-up' : null;
}
