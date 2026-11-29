// GENERATED from packages/core/src/ingredients/reading.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import type { PackageSize, ParsedIngredient, ReviewReason } from './ingredient-types.ts';

/**
 * What the parser read from one line, in a stable JSON shape. It is stored
 * with a correction, so the keys must not change without a new parser
 * version. Every key is always present.
 */
export interface ParserReading {
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  item: string | null;
  note: string | null;
  packageSize: PackageSize | null;
  flagReasons: ReviewReason[];
}

/**
 * Build the reading snapshot for a parsed line. `flagReasons` defaults to
 * the parser's own reasons. Pass a longer list to add reasons the caller
 * found, such as `unmatched-item`. The result is plain data with a fixed key
 * order, so it serializes the same way every time.
 */
export function buildParserReading(
  parsed: Pick<
    ParsedIngredient,
    'quantity' | 'quantityMax' | 'unit' | 'item' | 'note' | 'packageSize' | 'reviewReasons'
  >,
  flagReasons: readonly ReviewReason[] = parsed.reviewReasons,
): ParserReading {
  return {
    quantity: parsed.quantity,
    quantityMax: parsed.quantityMax,
    unit: parsed.unit,
    item: parsed.item,
    note: parsed.note,
    packageSize: parsed.packageSize
      ? { quantity: parsed.packageSize.quantity, unit: parsed.packageSize.unit }
      : null,
    flagReasons: [...flagReasons],
  };
}
