// What to show for one flagged ingredient line. Pure.
//
// The database keeps the read fields (amount, unit, note) and the matched
// ingredient, but not the item the parser found. The item is worked out
// again from the original text, as the recipe page does for the reasons.

import { parseIngredientLine } from '@beryl/core';
import { describeFlag } from '../recipes/review';

export interface FlaggedLine {
  id: string;
  position: number;
  original_text: string;
  quantity: number | null;
  quantity_max: number | null;
  unit: string | null;
  note: string | null;
  canonical_ingredient_id: string | null;
  /** Name of the matched ingredient, or null when none is matched. */
  canonical_name: string | null;
}

export interface ReadField {
  label: string;
  value: string;
}

export interface LineView {
  /** What the parser read, for display. Only fields that have a value. */
  fields: ReadField[];
  /** The ingredient name the parser found, or null. Prefills the forms. */
  item: string | null;
  /** The reasons in plain words, for example "Gives more than one choice". */
  reason: string;
}

/** A number without trailing zeros, at most three decimals. */
function formatNumber(value: number): string {
  return String(Number(value.toFixed(3)));
}

/** "2", "3–4", or null when there is no amount. */
export function formatAmount(quantity: number | null, max: number | null): string | null {
  if (quantity === null) return null;
  if (max === null || max === quantity) return formatNumber(quantity);
  return `${formatNumber(quantity)}–${formatNumber(max)}`;
}

export function describeLine(line: FlaggedLine): LineView {
  const item = parseIngredientLine(line.original_text).item;
  const fields: ReadField[] = [];
  const amount = formatAmount(line.quantity, line.quantity_max);
  if (amount !== null) fields.push({ label: 'Amount', value: amount });
  if (line.unit) fields.push({ label: 'Unit', value: line.unit });
  if (item !== null) fields.push({ label: 'Item', value: item });
  if (line.note) fields.push({ label: 'Note', value: line.note });
  fields.push({ label: 'Matched to', value: line.canonical_name ?? 'nothing yet' });

  const reason =
    describeFlag({
      needs_review: true,
      original_text: line.original_text,
      canonical_ingredient_id: line.canonical_ingredient_id,
    }) ?? '';
  return { fields, item, reason };
}
