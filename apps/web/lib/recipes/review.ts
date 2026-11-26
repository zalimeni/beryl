// Explain why an ingredient line was flagged, in plain words. Pure.
//
// The database stores only a yes/no flag (`needs_review`). The reasons are
// worked out again from the original text when a page needs them.

import { parseIngredientLine, reviewReasonsWithMatch, type ReviewReason } from '@beryl/core';

/** Short phrases for people. Every reason code needs one. */
export const REASON_PHRASES: Readonly<Record<ReviewReason, string>> = {
  'no-item': 'No ingredient name found',
  'digit-in-item': 'A number may be part of the name',
  'quantity-missing': 'The amount was not understood',
  'unknown-unit': 'The unit was not recognized',
  'bad-quantity': 'The amount looks wrong',
  alternative: 'Gives more than one choice',
  'multi-item': 'May be more than one ingredient',
  'compound-amount': 'Has more than one amount',
  'leftover-words': 'Extra words may be left in the name',
  'unmatched-item': 'Not matched to a known ingredient',
  equipment: 'Looks like equipment, not food',
  component: 'Made in the recipe, not bought',
};

/** Shown when a line is flagged but no reason can be found any more. */
export const GENERIC_REASON = 'Worth a quick check';

export function reasonPhrase(reason: ReviewReason): string {
  return REASON_PHRASES[reason];
}

/**
 * The reasons a stored line is flagged. It parses the original text again
 * and adds `unmatched-item` when the line has no canonical ingredient.
 */
export function reasonsForLine(
  originalText: string,
  canonicalIngredientId: string | null,
): ReviewReason[] {
  const parsed = parseIngredientLine(originalText);
  return reviewReasonsWithMatch(parsed, {
    id: canonicalIngredientId,
    method: canonicalIngredientId === null ? 'none' : 'name',
  });
}

/**
 * One sentence fragment for a flagged line, for example
 * "Gives more than one choice; not matched to a known ingredient".
 * Returns null for a line that is not flagged.
 */
export function describeFlag(line: {
  needs_review: boolean;
  original_text: string;
  canonical_ingredient_id: string | null;
}): string | null {
  if (!line.needs_review) return null;
  const phrases = reasonsForLine(line.original_text, line.canonical_ingredient_id).map(
    reasonPhrase,
  );
  if (phrases.length === 0) return GENERIC_REASON;
  const [first, ...rest] = phrases as [string, ...string[]];
  return [first, ...rest.map((phrase) => phrase.charAt(0).toLowerCase() + phrase.slice(1))].join(
    '; ',
  );
}

/** Where a flagged line's "fix" link goes, and what it says. */
export interface FixLink {
  /**
   * `to-fix` is a line to read. `new-ingredients` is a new wording, which is
   * matched once. Both open the Fix line sheet for the line, on the recipe page.
   */
  target: 'to-fix' | 'new-ingredients';
  label: string;
  /** The sheet field to focus. A new wording needs its ingredient. */
  focus: 'ingredient' | null;
}

/**
 * The link for a flagged line on the recipe page. A line in `lines_to_fix`
 * needs reading, so its link opens the sheet. A flagged line that is not there
 * is a new wording, which is matched under the ingredient field. When the
 * ids are unknown (`null`, a failed lookup), the line gets the plain link.
 */
export function fixLinkFor(lineId: string, linesToFix: ReadonlySet<string> | null): FixLink {
  if (linesToFix === null || linesToFix.has(lineId)) {
    return { target: 'to-fix', label: 'Fix this line', focus: null };
  }
  return { target: 'new-ingredients', label: 'Match the ingredient', focus: 'ingredient' };
}
