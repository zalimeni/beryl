// Plain-word count phrases for the needs-attention list and badge. Pure.

import type { AttentionSummaryRow } from './types';

/** "1 line", "2 lines". Pass `plural` for words that do not just add "s". */
export function countPhrase(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Counts as the app uses them. */
export interface AttentionSummary {
  /** Recipes with any flagged line. The same recipes as the list marker. */
  recipesWithFlaggedLines: number;
  /** Recipes with at least one line to fix, for the sentence. */
  recipesWithLinesToFix: number;
  flaggedLines: number;
  openItems: number;
  /** Wordings not in the catalog yet. Not in the badge. */
  unmatchedWordings: number;
  /**
   * What the navigation badge shows: recipes with any flagged line plus open
   * items. A recipe with only new wordings counts once, as it has a marker
   * in the list. The wordings themselves are not counted.
   */
  badgeCount: number;
}

export function toAttentionSummary(row: AttentionSummaryRow): AttentionSummary {
  return {
    recipesWithFlaggedLines: row.recipes_with_flagged_lines,
    recipesWithLinesToFix: row.recipes_with_lines_to_fix,
    flaggedLines: row.flagged_lines,
    openItems: row.open_items,
    unmatchedWordings: row.unmatched_wordings,
    badgeCount: row.recipes_with_flagged_lines + row.open_items,
  };
}

/** Words for the badge count, for example "3 items". Read aloud after the link name. */
export function badgeLabel(count: number): string {
  return countPhrase(count, 'item');
}

/** One quiet sentence for the top of the list, or null when nothing needs attention. */
export function summarySentence(summary: AttentionSummary): string | null {
  const parts: string[] = [];
  if (summary.flaggedLines > 0) {
    parts.push(
      `${countPhrase(summary.flaggedLines, 'ingredient line')} in ${countPhrase(
        summary.recipesWithLinesToFix,
        'recipe',
      )}`,
    );
  }
  if (summary.openItems > 0) {
    parts.push(countPhrase(summary.openItems, 'other item'));
  }
  return parts.length === 0 ? null : `${parts.join(' and ')} to check.`;
}
