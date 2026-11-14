import { singularize } from '../singular';
import type { ParsedIngredient } from '../types';
import { normalizeUnit } from '../units';
import type { ExpectedQuantity, Fixture } from './fixtures';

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

export interface FieldResult {
  quantity: boolean;
  unit: boolean;
  item: boolean;
  packageSize: boolean;
  note: boolean;
  /** Quantity, unit, and item are all right. This is the headline number. */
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
  return { quantity, unit, item, packageSize, note, line: quantity && unit && item };
}
