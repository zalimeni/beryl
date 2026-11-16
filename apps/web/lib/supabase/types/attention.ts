// TEMPORARY HAND-WRITTEN ROW TYPES for the needs-attention tables.
//
// They mirror supabase/migrations/20261115070000_needs_attention.sql. Once
// generated database types cover these objects, delete this file and import
// the generated types instead.

export type AttentionKind = 'import_failed' | 'capture_incomplete' | 'grocery_unmapped' | 'other';

export interface AttentionItemRow {
  id: string;
  kind: AttentionKind;
  summary: string;
  detail: unknown;
  recipe_id: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** The one row of the `attention_summary` view. */
export interface AttentionSummaryRow {
  recipes_with_flagged_lines: number;
  flagged_lines: number;
  open_items: number;
  /** Wordings not in the catalog yet. Added in 20261116220000. */
  unmatched_wordings: number;
}

/** One row of the `unmatched_wordings` view (20261116220000). */
export interface UnmatchedWordingRow {
  item: string;
  lines: number;
  recipes: number;
  line_id: string;
}

export type FoodGroup =
  | 'vegetable'
  | 'fruit'
  | 'grain'
  | 'protein'
  | 'dairy'
  | 'legume'
  | 'nut_seed'
  | 'fat_oil'
  | 'herb_spice'
  | 'sweetener'
  | 'condiment'
  | 'beverage'
  | 'other';

export type ShelfLifeClass = 'staple' | 'long_life' | 'perishable';
