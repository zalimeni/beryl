import type { CanonicalMatch } from './match';
import type { ParsedIngredient, ReviewReason } from './types';

/**
 * A row for `recipe_ingredients`. It holds the parsed columns only. The caller
 * adds `recipe_id`. The database sets `id` and the timestamps.
 */
export interface RecipeIngredientRow {
  position: number;
  section: string | null;
  original_text: string;
  quantity: number | null;
  quantity_max: number | null;
  unit: string | null;
  canonical_ingredient_id: string | null;
  note: string | null;
  needs_review: boolean;
}

/**
 * The review reasons of a parsed line plus the match result. An item that
 * found no canonical ingredient adds `unmatched-item`.
 */
export function reviewReasonsWithMatch(
  parsed: Pick<ParsedIngredient, 'item' | 'reviewReasons'>,
  match: CanonicalMatch,
): ReviewReason[] {
  const reasons = [...parsed.reviewReasons];
  if (parsed.item !== null && match.id === null) reasons.push('unmatched-item');
  return reasons;
}

/** The database allows only quantity > 0 and quantity_max >= quantity. */
function validAmount(quantity: number | null, max: number | null): boolean {
  if (quantity === null) return max === null;
  if (!Number.isFinite(quantity) || quantity <= 0) return false;
  return max === null || (Number.isFinite(max) && max >= quantity);
}

/**
 * Turn parsed lines and their canonical matches into rows. The two arrays
 * line up by index. An amount the database would reject is stored as null
 * and the row is marked for review. The package size has no column yet and
 * is not stored.
 *
 * Throws a RangeError when the arrays differ in length or a header line is
 * passed, since both are caller mistakes.
 */
export function toRecipeIngredientRows(
  parsed: readonly (ParsedIngredient & { position?: number })[],
  matches: readonly CanonicalMatch[],
): RecipeIngredientRow[] {
  if (parsed.length !== matches.length) {
    throw new RangeError(`got ${parsed.length} parsed lines but ${matches.length} matches`);
  }
  return parsed.map((line, index) => {
    if (line.isSectionHeader) throw new RangeError(`line ${index} is a section header, not a row`);
    const match = matches[index] as CanonicalMatch;
    const amountOk = validAmount(line.quantity, line.quantityMax);
    return {
      position: line.position ?? index,
      section: line.section,
      original_text: line.originalText,
      quantity: amountOk ? line.quantity : null,
      quantity_max: amountOk ? line.quantityMax : null,
      unit: line.unit,
      canonical_ingredient_id: match.id,
      note: line.note,
      needs_review: !amountOk || reviewReasonsWithMatch(line, match).length > 0,
    };
  });
}
