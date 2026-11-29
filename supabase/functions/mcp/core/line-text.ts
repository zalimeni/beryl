// GENERATED from packages/core/src/ingredients/line-text.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * Build the text of an ingredient line from its fields. Pure.
 *
 * This is the "rewrite rule" of the Fix line sheet: when a person fixes a
 * line, the stored line text is rebuilt from the fields, so the text and the
 * reading agree and the parser reads the text back as the same fields. The
 * same text is the sheet's "Will read as" preview.
 *
 * The unit is shown as `displayUnit` shows it ("tins", "tin"). The parser
 * reads those words back to the unit key. The ingredient and the note are
 * used as given, after trimming and collapsing spaces.
 */
import { displayUnit } from './units-display.ts';

export interface LineFields {
  /** The amount, or the low end of a range. Null for none. */
  quantity: number | null;
  /** The high end of a range. Null when the amount is not a range. */
  quantityMax: number | null;
  /** A unit key from the unit table. Null for none. */
  unit: string | null;
  /** The ingredient name or wording. Null or empty for none. */
  item: string | null;
  /** Size, preparation, and serving text. Null or empty for none. */
  note: string | null;
}

/** Fractions a cook writes by hand, with the value each one stands for. */
const FRACTIONS: readonly (readonly [number, string])[] = [
  [1 / 8, '1/8'],
  [1 / 4, '1/4'],
  [1 / 3, '1/3'],
  [1 / 2, '1/2'],
  [2 / 3, '2/3'],
  [3 / 4, '3/4'],
];

const NEAR = 0.005;

/**
 * An amount as a cook writes it: "2", "1 1/2", "1/4", or a decimal such as
 * "0.35" when no common fraction is close. The result reads back to the same
 * number, within the parser's own rounding.
 */
export function writtenAmount(value: number): string {
  const whole = Math.floor(value);
  const rest = value - whole;
  if (rest < NEAR) return String(whole);
  if (rest > 1 - NEAR) return String(whole + 1);
  const hit = FRACTIONS.find(([fraction]) => Math.abs(fraction - rest) < NEAR);
  if (hit) return whole === 0 ? hit[1] : `${whole} ${hit[1]}`;
  return String(Number(value.toFixed(3)));
}

const collapse = (text: string | null): string => (text ?? '').replace(/\s+/g, ' ').trim();

/** "2", "3-4", or an empty string when there is no amount. */
export function formatAmountRange(quantity: number | null, quantityMax: number | null): string {
  if (quantity === null) return '';
  if (quantityMax === null || quantityMax === quantity) return writtenAmount(quantity);
  return `${writtenAmount(quantity)}-${writtenAmount(quantityMax)}`;
}

/**
 * The line as text, for example "2 tins chickpeas, drained". Parts that are
 * empty are left out. Returns an empty string when every part is empty.
 */
export function buildLineText(fields: LineFields): string {
  const parts: string[] = [];
  const amount = formatAmountRange(fields.quantity, fields.quantityMax);
  if (amount !== '') parts.push(amount);
  if (fields.unit !== null && fields.unit !== '') {
    parts.push(displayUnit(fields.unit, fields.quantityMax ?? fields.quantity ?? 1));
  }
  const item = collapse(fields.item);
  if (item !== '') parts.push(item);
  const text = parts.join(' ');
  const note = collapse(fields.note);
  if (note === '') return text;
  return text === '' ? note : `${text}, ${note}`;
}
