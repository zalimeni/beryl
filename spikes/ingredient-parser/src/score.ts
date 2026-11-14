import { unitKey } from "./units.js";
import type { Fixture, Parsed, Quantity } from "./types.js";

const EPSILON = 0.001;

const toRange = (q: Quantity): [number, number] | null => (q === null ? null : Array.isArray(q) ? q : [q, q]);

export function quantityEqual(a: Quantity, b: Quantity): boolean {
  const ra = toRange(a);
  const rb = toRange(b);
  if (ra === null || rb === null) return ra === rb;
  return Math.abs(ra[0] - rb[0]) < EPSILON && Math.abs(ra[1] - rb[1]) < EPSILON;
}

function singular(word: string): string {
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") && word.length > 3) return word.slice(0, -1);
  return word;
}

/** Comparison key for item names: case, punctuation, "&" and plural endings do not matter. */
export function itemKey(item: string | null): string | null {
  if (item === null) return null;
  const words = item
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map(singular);
  return words.length ? words.join(" ") : null;
}

/** Comparison key for notes: a sorted set of words, so word order does not matter. */
export function noteKey(note: string | null): string {
  if (note === null) return "";
  const words = note.toLowerCase().replace(/[^a-z0-9\s'-]/g, " ").split(/\s+/).filter(Boolean);
  return [...new Set(words)].sort().join(" ");
}

/**
 * Lenient item match. Cuts the parsed item at the first comma or parenthesis, then accepts it
 * when it equals the expected item or ends with it ("large onion" matches "onion").
 * This removes the effect of one convention choice: where size and prep words go.
 */
export function itemLenientMatch(expected: string | null, actual: string | null): boolean {
  if (expected === null || actual === null) return expected === actual;
  const cut = actual.split(/[,(]/)[0] ?? "";
  const e = itemKey(expected);
  const a = itemKey(cut);
  return e !== null && a !== null && (a === e || a.endsWith(` ${e}`));
}

export interface FieldResult {
  quantity: boolean;
  unit: boolean;
  item: boolean;
  note: boolean;
  /** quantity, unit and item all correct. */
  line: boolean;
  /** quantity, unit, item and note all correct. */
  lineWithNote: boolean;
  /** quantity and unit right, item right under the lenient rule. */
  lineLenient: boolean;
}

export function score(fixture: Fixture, parsed: Parsed): FieldResult {
  const expectedHeader = fixture.item === null && fixture.shape === "header";
  const quantity = quantityEqual(fixture.quantity, parsed.quantity);
  const unit = unitKey(fixture.unit) === unitKey(parsed.unit);
  const item = parsed.header === expectedHeader && itemKey(fixture.item) === itemKey(parsed.item);
  const note = noteKey(fixture.note) === noteKey(parsed.note);
  const line = quantity && unit && item;
  const itemLenient = parsed.header === expectedHeader && itemLenientMatch(fixture.item, parsed.item);
  return { quantity, unit, item, note, line, lineWithNote: line && note, lineLenient: quantity && unit && itemLenient };
}
