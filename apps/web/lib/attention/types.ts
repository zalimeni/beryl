import type { Enums, Tables } from '../supabase/database.types';

// Names for the generated needs-attention types. Regenerate them with
// `pnpm db:types`; do not write row types by hand.

export type AttentionKind = Enums<'attention_kind'>;
export type FoodGroup = Enums<'food_group'>;
export type ShelfLifeClass = Enums<'shelf_life_class'>;

/**
 * Postgres reports every view column as nullable, so the generated view
 * rows allow null everywhere. This is the row with the columns that the
 * view never leaves null.
 */
type NonNullView<T> = { [K in keyof T]: NonNullable<T[K]> };

/** The one row of the `attention_summary` view. Every count is set. */
export type AttentionSummaryRow = NonNullView<Tables<'attention_summary'>>;

/** One row of the `unmatched_wordings` view. Every column is set. */
export type UnmatchedWordingRow = NonNullView<Tables<'unmatched_wordings'>>;
