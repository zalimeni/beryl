// The optional buy-as override on a recipe ingredient line (#304). Pure.
//
// The editor keeps the ingredients as one block of text, so a line has no id
// the form can hold on to. An override is keyed the way `save_recipe` keys a
// kept line: the line's original text, and its place among lines with that
// text ("the second garlic"). The form carries the overrides in one hidden
// field, as JSON, so the draft that the device keeps holds them too.

import type { BuyAs } from '@beryl/core';

export const BUY_AS_KINDS = ['pantry', 'whole', 'measured'] as const satisfies readonly BuyAs[];
export type BuyAsKind = (typeof BUY_AS_KINDS)[number];

/** The most overrides one form may carry. The editor allows 300 lines. */
export const MAX_OVERRIDES = 300;

/** What the control shows. Plain words, no voice (`docs/voice.md`). */
export const BUY_AS_CHOICES: readonly { value: '' | BuyAsKind; label: string }[] = [
  { value: '', label: 'Catalog default' },
  { value: 'pantry', label: 'A jar or pack that lasts (pantry)' },
  { value: 'whole', label: 'One whole item, no amount (whole)' },
  { value: 'measured', label: 'Bought by amount (measured)' },
];

export const BUY_AS_SHORT: Readonly<Record<BuyAsKind, string>> = {
  pantry: 'Pantry',
  whole: 'Whole',
  measured: 'Measured',
};

export function isBuyAsKind(value: unknown): value is BuyAsKind {
  return typeof value === 'string' && (BUY_AS_KINDS as readonly string[]).includes(value);
}

/** One override: the line's text, its place among lines with that text (from 1), and the kind. */
export interface LineOverride {
  readonly text: string;
  readonly occurrence: number;
  readonly kind: BuyAsKind;
}

/** The key of a line, for a lookup. */
export function lineKey(text: string, occurrence: number): string {
  return `${occurrence}\u0000${text}`;
}

/** The place of each text among lines with the same text, from 1, in the order given. */
export function occurrences(texts: readonly string[]): number[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const next = (seen.get(text) ?? 0) + 1;
    seen.set(text, next);
    return next;
  });
}

/** Write the overrides as the form carries them. Empty for none. */
export function serializeOverrides(overrides: readonly LineOverride[]): string {
  if (overrides.length === 0) return '';
  return JSON.stringify(overrides.map((o) => [o.text, o.occurrence, o.kind]));
}

/**
 * Read the form's text. Blank means none. Returns null when the text is not
 * a list of [text, place, kind] with a known kind, so a bad post is refused
 * rather than half read. A repeat of the same line keeps the last kind.
 */
export function parseOverrides(raw: string): LineOverride[] | null {
  if (raw.trim() === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_OVERRIDES) return null;
  const byKey = new Map<string, LineOverride>();
  for (const entry of parsed as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 3) return null;
    const [text, occurrence, kind] = entry as unknown[];
    if (typeof text !== 'string' || text === '') return null;
    if (typeof occurrence !== 'number' || !Number.isInteger(occurrence) || occurrence < 1) {
      return null;
    }
    if (!isBuyAsKind(kind)) return null;
    byKey.set(lineKey(text, occurrence), { text, occurrence, kind });
  }
  return [...byKey.values()];
}

/** The overrides stored on a recipe's lines, as the editor holds them. */
export function lineOverrides(
  lines: readonly { position: number; original_text: string; buy_as: BuyAsKind | null }[],
): LineOverride[] {
  const ordered = [...lines].sort((a, b) => a.position - b.position);
  const places = occurrences(ordered.map((l) => l.original_text));
  const found: LineOverride[] = [];
  ordered.forEach((line, i) => {
    if (line.buy_as !== null) {
      found.push({ text: line.original_text, occurrence: places[i]!, kind: line.buy_as });
    }
  });
  return found;
}

/** The form's text for the overrides stored on a recipe's lines. */
export function overridesFromLines(
  lines: readonly { position: number; original_text: string; buy_as: BuyAsKind | null }[],
): string {
  return serializeOverrides(lineOverrides(lines));
}

/** Keep only the overrides that still name a line of the text, in the order of the lines. */
export function overridesForLines(
  lineTexts: readonly string[],
  overrides: readonly LineOverride[],
): LineOverride[] {
  const byKey = new Map(overrides.map((o) => [lineKey(o.text, o.occurrence), o]));
  const places = occurrences(lineTexts);
  const kept: LineOverride[] = [];
  lineTexts.forEach((text, i) => {
    const found = byKey.get(lineKey(text, places[i]!));
    if (found) kept.push(found);
  });
  return kept;
}

/**
 * Add `buyAs` to every row: the line's kind, or null for none. Rows without
 * an entry get null, so a line a person set back to "Catalog default" is
 * cleared. Only the editor calls this; any other caller leaves `buyAs` off,
 * and `save_recipe` then keeps what the line had.
 */
export function withOverrides<T extends { original_text: string; position: number }>(
  rows: readonly T[],
  overrides: readonly LineOverride[],
): (T & { buyAs: BuyAsKind | null })[] {
  const byKey = new Map(overrides.map((o) => [lineKey(o.text, o.occurrence), o.kind]));
  // The database counts by position, so the places are counted by position too.
  const order = rows.map((_, i) => i).sort((a, b) => rows[a]!.position - rows[b]!.position);
  const places = occurrences(order.map((i) => rows[i]!.original_text));
  const placeOf = new Map(order.map((rowIndex, n) => [rowIndex, places[n]!]));
  return rows.map((row, i) => ({
    ...row,
    buyAs: byKey.get(lineKey(row.original_text, placeOf.get(i)!)) ?? null,
  }));
}
