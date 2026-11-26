import type { ShareLine } from '@beryl/core';

export interface ShareQueryRow {
  id: string;
  title: string;
  amount_text: string | null;
  grocery_queue_recipes: { recipes: { id: string; title: string } | null }[];
}

/** Flatten the query rows. A link whose recipe is gone is dropped. */
export function toShareLines(rows: readonly ShareQueryRow[]): ShareLine[] {
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    amountText: row.amount_text,
    recipes: row.grocery_queue_recipes.flatMap((link) => (link.recipes ? [link.recipes] : [])),
  }));
}
