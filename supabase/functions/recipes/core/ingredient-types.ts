// GENERATED from packages/core/src/ingredients/types.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/** A size such as "14 oz" printed on a package, or the size of each counted item. */
export interface PackageSize {
  quantity: number;
  /** A unit key from the unit table. Always a weight or a volume. */
  unit: string;
}

/**
 * Why a line needs review. The first nine come from the flag rule. The last
 * three are added by the caller when no canonical ingredient matched:
 * `unmatched-item`, `equipment` when the item is a kitchen tool, or
 * `component` when the line names a part made in the same recipe. A
 * `component` line is not flagged for review on its own.
 */
export type ReviewReason =
  | 'no-item'
  | 'digit-in-item'
  | 'quantity-missing'
  | 'unknown-unit'
  | 'bad-quantity'
  | 'alternative'
  | 'multi-item'
  | 'compound-amount'
  | 'leftover-words'
  | 'unmatched-item'
  | 'equipment'
  | 'component';

/** The reasons the flag rule itself can give. */
export type FlagReason = Exclude<ReviewReason, 'unmatched-item' | 'equipment' | 'component'>;

export interface ParsedIngredient {
  /** The line exactly as it was passed in. */
  originalText: string;
  /** True for lines such as "For the sauce:". All other fields are empty except `section`. */
  isSectionHeader: boolean;
  /**
   * For a header line, the section name it introduces ("sauce"). For any other
   * line, null. `parseIngredientBlock` fills it in on the lines under a header.
   */
  section: string | null;
  /** The amount, or the low end of a range. Null when the line has none. */
  quantity: number | null;
  /** The high end of a range such as "2-3". Null when the amount is not a range. */
  quantityMax: number | null;
  /** A unit key from the unit table. Null for plain counts such as "2 eggs". */
  unit: string | null;
  /** Lowercase item name, singular where a simple rule can do it. Null when none was found. */
  item: string | null;
  /** Size, preparation, and serving text, in reading order. */
  note: string | null;
  /** A parenthetical size such as "(14 oz)", when one is present. */
  packageSize: PackageSize | null;
  needsReview: boolean;
  reviewReasons: ReviewReason[];
}

/** A parsed line that came from a block. */
export interface PositionedIngredient extends ParsedIngredient {
  /** Zero-based order among the ingredient lines. Header lines do not count. */
  position: number;
}
