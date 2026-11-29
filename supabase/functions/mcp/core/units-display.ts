// GENERATED from packages/core/src/ingredients/units-display.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * How a unit reads in grocery line titles. Display only: the unit keys in
 * `units.ts` are what the database stores, and nothing here changes them.
 * Vendored to the mcp function, which rebuilds line text for fixes.
 */
import { UNIT_TABLE } from './units.ts';

export interface UnitDisplay {
  one: string;
  many: string;
}

/** Symbols and abbreviations. They read the same at any quantity. */
export const SYMBOL_UNITS: ReadonlySet<string> = new Set([
  'tsp',
  'tbsp',
  'dsp',
  'fl oz',
  'ml',
  'l',
  'dl',
  'cl',
  'oz',
  'lb',
  'g',
  'kg',
  'mg',
]);

/**
 * The one table of display names. Only units that need more than "add an s"
 * are listed: the British word, or an irregular plural.
 */
export const UNIT_DISPLAY: Readonly<Record<string, UnitDisplay>> = {
  can: { one: 'tin', many: 'tins' },
  dozen: { one: 'dozen', many: 'dozen' },
  loaf: { one: 'loaf', many: 'loaves' },
  leaf: { one: 'leaf', many: 'leaves' },
};

const SIBILANT = /(?:s|x|z|ch|sh)$/;

/** The unit as it should read next to `quantity`. Unknown keys pass through. */
export function displayUnit(key: string, quantity: number): string {
  if (SYMBOL_UNITS.has(key)) return key;
  const hit = UNIT_DISPLAY[key];
  const many = quantity > 1;
  if (hit) return many ? hit.many : hit.one;
  if (!many) return key;
  if (!UNIT_TABLE.some((u) => u.key === key)) return key;
  return SIBILANT.test(key) ? `${key}es` : `${key}s`;
}
