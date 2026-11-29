// GENERATED from packages/core/src/ingredients/rows.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { findComponent, componentParts, type ComponentParts, NO_PARTS } from './component.ts';
import { isEquipmentItem } from './equipment.ts';
import type { CanonicalMatch } from './match.ts';
import type { ParsedIngredient, ReviewReason } from './ingredient-types.ts';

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
  /** The item the parser read: lowercase, spaces collapsed. Null when none. */
  item: string | null;
  /**
   * True when the line's only flag reason is that its item found no
   * ingredient. A later match of the same wording may then clear the flag.
   */
  flag_only_unmatched: boolean;
}

/**
 * The review reasons of a parsed line plus the match result. An item that
 * found no canonical ingredient adds `unmatched-item`, or `equipment` when
 * the item names kitchen equipment ("saucepan", "kitchen twine"). Equipment
 * is flagged so a person can remove the line, but it is not a missing food:
 * a later catalog match cannot clear it (`flag_only_unmatched` stays false).
 *
 * With `parts`, an unmatched line that names a part of the same recipe ("all
 * of the sauce" under "For the sauce") gets `component` instead. That reason
 * does not flag the line: it is not an unknown ingredient, and the words
 * that name the part ("all of", "from above") are not leftover words.
 */
export function reviewReasonsWithMatch(
  parsed: Pick<ParsedIngredient, 'item' | 'reviewReasons'> & {
    originalText?: string;
    section?: string | null;
  },
  match: CanonicalMatch,
  parts: ComponentParts = NO_PARTS,
): ReviewReason[] {
  const reasons = [...parsed.reviewReasons];
  if (parsed.item === null || match.id !== null) return reasons;
  if (isEquipmentItem(parsed.item)) return [...reasons, 'equipment'];
  if (parsed.originalText && findComponent(parsed.originalText, parts, parsed.section) !== null) {
    // "all of the sauce": the reference words are no stray words.
    return [...reasons.filter((reason) => reason !== 'leftover-words'), 'component'];
  }
  return [...reasons, 'unmatched-item'];
}

/** The reasons that ask a person to look. `component` is only a note. */
export const flagging = (reasons: readonly ReviewReason[]): ReviewReason[] =>
  reasons.filter((reason) => reason !== 'component');

/** The item as stored: lowercase, spaces collapsed, trimmed. Null when blank. */
function storedItem(item: string | null): string | null {
  if (item === null) return null;
  const cleaned = item.replace(/\s+/g, ' ').trim().toLowerCase();
  return cleaned === '' ? null : cleaned;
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
 * is not stored. `flag_only_unmatched` is false for a rejected amount, since
 * that is a second reason to check the line.
 *
 * Throws a RangeError when the arrays differ in length or a header line is
 * passed, since both are caller mistakes.
 */
export function toRecipeIngredientRows(
  parsed: readonly (ParsedIngredient & { position?: number })[],
  matches: readonly CanonicalMatch[],
  knownParts?: ComponentParts,
): RecipeIngredientRow[] {
  if (parsed.length !== matches.length) {
    throw new RangeError(`got ${parsed.length} parsed lines but ${matches.length} matches`);
  }
  // The parts a line can refer to: the section headings of this batch.
  // A caller that reads one line alone (Match again) passes the recipe's parts.
  const parts = knownParts ?? componentParts({ sectionNames: parsed.map((line) => line.section) });
  return parsed.map((line, index) => {
    if (line.isSectionHeader) throw new RangeError(`line ${index} is a section header, not a row`);
    const match = matches[index] as CanonicalMatch;
    const amountOk = validAmount(line.quantity, line.quantityMax);
    const reasons = flagging(reviewReasonsWithMatch(line, match, parts));
    return {
      position: line.position ?? index,
      section: line.section,
      original_text: line.originalText,
      quantity: amountOk ? line.quantity : null,
      quantity_max: amountOk ? line.quantityMax : null,
      unit: line.unit,
      canonical_ingredient_id: match.id,
      note: line.note,
      needs_review: !amountOk || reasons.length > 0,
      item: storedItem(line.item),
      flag_only_unmatched: amountOk && reasons.length === 1 && reasons[0] === 'unmatched-item',
    };
  });
}
