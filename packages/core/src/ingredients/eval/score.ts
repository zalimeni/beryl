import { singularize } from '../singular';
import type { ParsedIngredient } from '../types';
import { normalizeUnit } from '../units';
import { asserts, type ExpectedQuantity, type Fixture } from './fixtures';

const EPSILON = 0.001;

const toRange = (quantity: ExpectedQuantity): [number, number] | null =>
  quantity === null ? null : Array.isArray(quantity) ? quantity : [quantity, quantity];

export function quantityEqual(a: ExpectedQuantity, b: ExpectedQuantity): boolean {
  const left = toRange(a);
  const right = toRange(b);
  if (left === null || right === null) return left === right;
  return Math.abs(left[0] - right[0]) < EPSILON && Math.abs(left[1] - right[1]) < EPSILON;
}

/** Comparison key for items: case, punctuation, "&", and plural endings do not matter. */
export function itemKey(item: string | null): string | null {
  if (item === null) return null;
  const words = item
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singularize);
  return words.length ? words.join(' ') : null;
}

/** Comparison key for notes: a sorted set of words, so word order does not matter. */
export function noteKey(note: string | null): string {
  if (note === null) return '';
  const words = note
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return [...new Set(words)].sort().join(' ');
}

/** Known units compare by key. Unknown units compare by their lowercase text. */
const unitKey = (unit: string | null): string | null =>
  unit === null ? null : (normalizeUnit(unit) ?? unit.toLowerCase());

/**
 * One line's score. A field the fixture does not assert counts as right
 * here, so it never makes a line wrong. `checked` says which fields were
 * scored, and the accuracy columns count only those.
 */
export interface FieldResult {
  checked: Record<'quantity' | 'unit' | 'item' | 'packageSize' | 'note', boolean>;
  quantity: boolean;
  unit: boolean;
  item: boolean;
  packageSize: boolean;
  note: boolean;
  /** Quantity, unit, and item are all right (those asserted). This is the headline number. */
  line: boolean;
}

export function score(fixture: Fixture, parsed: ParsedIngredient): FieldResult {
  const expectedHeader = fixture.shape === 'header';
  const actualQuantity: ExpectedQuantity =
    parsed.quantity === null
      ? null
      : parsed.quantityMax === null
        ? parsed.quantity
        : [parsed.quantity, parsed.quantityMax];
  const quantity = quantityEqual(fixture.quantity, actualQuantity);
  const unit = unitKey(fixture.unit) === unitKey(parsed.unit);
  const item =
    parsed.isSectionHeader === expectedHeader && itemKey(fixture.item) === itemKey(parsed.item);
  const expectedSize = fixture.packageSize ?? null;
  const actualSize = parsed.packageSize;
  const packageSize =
    expectedSize === null || actualSize === null
      ? expectedSize === actualSize
      : Math.abs(expectedSize.quantity - actualSize.quantity) < EPSILON &&
        unitKey(expectedSize.unit) === unitKey(actualSize.unit);
  const note = noteKey(fixture.note) === noteKey(parsed.note);
  const checked = {
    quantity: asserts(fixture, 'quantity'),
    unit: asserts(fixture, 'unit'),
    item: asserts(fixture, 'item'),
    packageSize: asserts(fixture, 'packageSize'),
    note: asserts(fixture, 'note'),
  };
  const result = {
    quantity: quantity || !checked.quantity,
    unit: unit || !checked.unit,
    item: item || !checked.item,
    packageSize: packageSize || !checked.packageSize,
    note: note || !checked.note,
  };
  return { checked, ...result, line: result.quantity && result.unit && result.item };
}
