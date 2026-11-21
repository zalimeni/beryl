// Counts and sentences for a Paprika import. Pure.

import { VOICE } from '../voice/phrases';

/** What the server reports for one batch. */
export interface BatchResult {
  imported: number;
  /** Skipped because the recipe was already saved. */
  skipped: number;
  failed: number;
  /** Imported recipes that have at least one ingredient line to check. */
  needCheck: number;
  /** Imported recipes with a warning, such as no readable time. */
  withWarnings: number;
}

export interface Totals extends BatchResult {
  /** Recipes the file lists. */
  total: number;
  /** Recipes sent and answered so far. */
  processed: number;
}

export type Outcome = 'done' | 'cancelled' | 'interrupted';

export const emptyTotals = (total: number): Totals => ({
  total,
  processed: 0,
  imported: 0,
  skipped: 0,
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
      return `${VOICE.notToWorry} That stopped before the end, but what came across is kept. Run it again to finish, and nothing will be saved twice.`;
  }
}

/** The facts of the finished summary, in plain words. Lines with a zero are left out, except the first. */
export function summaryLines(totals: Totals): string[] {
  const lines = [`Imported ${recipes(totals.imported)}.`];
  if (totals.skipped > 0) {
    lines.push(
      `Skipped ${totals.skipped} already saved (${totals.skipped === 1 ? 'a duplicate' : 'duplicates'}).`,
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
