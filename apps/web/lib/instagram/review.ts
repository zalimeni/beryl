// The review step of the Instagram import, and the summary lines. Pure.
//
// A first run leaves each edited recipe in `asked`. The person chooses Replace
// or Keep mine for each (Keep mine is the default). The chosen posts are sent
// again with `replaceEdited` set, and the answer is folded into the first report.

import type { AskedPost, RunReport } from './run';

export type Choice = 'replace' | 'keep';

const recipes = (count: number): string => `${count} ${count === 1 ? 'recipe' : 'recipes'}`;

/** The post links to send again: the asked posts the person chose to replace. */
export function chosenLinks(
  asked: readonly AskedPost[],
  choices: Record<string, Choice>,
): string[] {
  return asked.filter((post) => choices[post.recipeId] === 'replace').map((post) => post.url);
}

/**
 * Fold the answer of a review pass into the report. A recipe the pass replaced,
 * or found already up to date, is no longer kept. One that could not be read
 * again stays kept. The review list is closed.
 */
export function mergeReview(first: RunReport, pass: RunReport): RunReport {
  return {
    ...first,
    imported: [...first.imported, ...pass.imported],
    noRecipe: [...first.noRecipe, ...pass.noRecipe],
    noRecipeByMessage: [...first.noRecipeByMessage, ...pass.noRecipeByMessage],
    failed: [...first.failed, ...pass.failed],
    unread: [...first.unread, ...pass.unread],
    replaced: first.replaced + pass.replaced,
    unchanged: first.unchanged + pass.unchanged,
    kept: Math.max(0, first.kept - pass.replaced - pass.unchanged),
    skipped: first.skipped + pass.skipped,
    needCheck: first.needCheck + pass.needCheck,
    asked: [],
  };
}

/** Close the review with nothing replaced. */
export function closeReview(report: RunReport): RunReport {
  return { ...report, asked: [] };
}

/** The counts of a finished run, in plain words. Lines with a zero are left out, except New. */
export function summaryLines(report: RunReport): string[] {
  const lines = [`New: ${recipes(report.imported.length)}.`];
  if (report.replaced > 0) lines.push(`Replaced from Instagram: ${recipes(report.replaced)}.`);
  if (report.kept > 0) {
    lines.push(
      `Kept, because you edited ${report.kept === 1 ? 'it' : 'them'}: ${recipes(report.kept)}.`,
    );
  }
  if (report.unchanged > 0) lines.push(`Already up to date: ${recipes(report.unchanged)}.`);
  if (report.skipped > 0) {
    lines.push(`Skipped ${report.skipped} that match more than one saved recipe.`);
  }
  return lines;
}
