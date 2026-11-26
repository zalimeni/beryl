// The Fix line sheet, as pure functions: the sheet's fields, the "Will read
// as" preview, the reading the fields give, and the catalog pills. No React,
// no database. The sheet and its server actions both use these, so the preview
// and the stored line agree.

import { buildLineText, formatAmountRange, singularize } from '@beryl/core';
import { z } from 'zod';
import {
  FIX_LIMITS,
  NO_UNIT,
  parseAmount,
  parseFixForm,
  type FixFieldErrors,
  type FixFormValues,
  type FixReadingInput,
} from './fix-reading';
import { isBuyAsKind, type BuyAsKind } from '../recipes/buy-as-overrides';

/** What the sheet edits. All text, so it can be shown again after an error. */
export interface SheetValues {
  /** "2", "1 1/2", or a range such as "3-4". */
  amount: string;
  unit: string;
  ingredient: string;
  note: string;
  /** "" for the catalog default, or a buy-as kind. */
  buyAs: string;
}

export type SheetFieldName = keyof SheetValues;
export type SheetFieldErrors = Partial<Record<SheetFieldName, string>>;

/** The longest line text the sheet writes. Matches the stored reading limits. */
export const LINE_TEXT_MAX = 300;
/** The most pills of likely matches. */
export const MAX_PILLS = 6;

/** The sheet's values for a stored line. */
export function sheetValues(fix: FixFormValues, buyAs: string | null): SheetValues {
  const quantity = fix.quantity === '' ? null : parseAmount(fix.quantity);
  const max = fix.quantityMax === '' ? null : parseAmount(fix.quantityMax);
  return {
    amount: formatAmountRange(quantity, max),
    unit: fix.unit,
    ingredient: fix.ingredient,
    note: fix.note,
    buyAs: buyAs !== null && isBuyAsKind(buyAs) ? buyAs : '',
  };
}

const RANGE = /^\s*(.+?)\s*(?:-|–|—|\bto\b)\s*(.+?)\s*$/i;

/**
 * Split the amount field into the low and high ends. "3-4" and "3 to 4" are a
 * range, "1 1/2" and "1/2" are one amount. Not checked here: `parseFixForm`
 * checks the numbers.
 */
export function splitAmount(text: string): { quantity: string; quantityMax: string } {
  const trimmed = text.trim();
  // A plain amount, even with a slash or a space, is not a range.
  if (parseAmount(trimmed) !== null || trimmed === '')
    return { quantity: trimmed, quantityMax: '' };
  const match = RANGE.exec(trimmed);
  if (match) return { quantity: match[1]!, quantityMax: match[2]! };
  return { quantity: trimmed, quantityMax: '' };
}

/** The sheet's values as the "Fix reading" form values. */
export function toFixValues(values: SheetValues): FixFormValues {
  return {
    ...splitAmount(values.amount),
    unit: values.unit,
    ingredient: values.ingredient,
    note: values.note,
  };
}

export type ParsedSheet =
  | {
      readonly ok: true;
      readonly reading: FixReadingInput;
      readonly buyAs: BuyAsKind | null;
      /** The rebuilt line text. */
      readonly text: string;
    }
  | { readonly ok: false; readonly errors: SheetFieldErrors };

/** Text for the line from a checked reading. */
export function readingText(reading: FixReadingInput): string {
  return buildLineText({
    quantity: reading.quantity,
    quantityMax: reading.quantityMax,
    unit: reading.unit,
    item: reading.ingredient,
    note: reading.note,
  });
}

function toSheetErrors(errors: FixFieldErrors): SheetFieldErrors {
  const out: SheetFieldErrors = {};
  const amount = errors.quantity ?? errors.quantityMax;
  if (amount) out.amount = amount;
  if (errors.unit) out.unit = errors.unit;
  if (errors.ingredient) out.ingredient = errors.ingredient;
  if (errors.note) out.note = errors.note;
  return out;
}

/** Check the sheet and build the reading and the new line text. */
export function parseSheet(values: SheetValues): ParsedSheet {
  const checked = parseFixForm(toFixValues(values));
  if (!checked.ok) return { ok: false, errors: toSheetErrors(checked.errors) };
  const text = readingText(checked.data);
  if (text === '') {
    return { ok: false, errors: { ingredient: 'Add an ingredient, an amount, or a note.' } };
  }
  if (text.length > LINE_TEXT_MAX) {
    return {
      ok: false,
      errors: { note: `The line must be ${LINE_TEXT_MAX} characters or fewer.` },
    };
  }
  if (values.buyAs !== '' && !isBuyAsKind(values.buyAs)) {
    return { ok: false, errors: { buyAs: 'Choose from the list.' } };
  }
  return {
    ok: true,
    reading: checked.data,
    buyAs: isBuyAsKind(values.buyAs) ? values.buyAs : null,
    text,
  };
}

/** The "Will read as" preview, or null when a field is not valid yet. */
export function previewText(values: SheetValues): string | null {
  const parsed = parseSheet(values);
  return parsed.ok ? parsed.text : null;
}

// Pills ---------------------------------------------------------------

export interface PillEntry {
  name: string;
  aliases?: readonly string[];
}

const STOP = new Set(['of', 'and', 'or', 'a', 'the', 'fresh', 'dried', 'for', 'to', 'in']);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1 && !STOP.has(word))
    .map(singularize);
}

/**
 * Likely catalog matches for a line, best first, at most `limit`. A name
 * scores by the share of its words found in the line's text, and an exact
 * match of the wording scores highest. The current match is always first.
 * Words are compared in their singular form, so "tomatoes" finds "tomato".
 */
export function likelyMatches(
  text: string,
  wording: string | null,
  catalog: readonly PillEntry[],
  current: string | null,
  limit: number = MAX_PILLS,
): string[] {
  const textWords = new Set(words(text));
  const wordingKey = wording?.toLowerCase().trim() ?? '';
  const scored: { name: string; score: number }[] = [];
  for (const entry of catalog) {
    if (entry.name === current) continue;
    let score = 0;
    for (const label of [entry.name, ...(entry.aliases ?? [])]) {
      const own = words(label);
      if (own.length === 0) continue;
      const hit = own.filter((word) => textWords.has(word)).length;
      if (hit === 0) continue;
      let value = hit / own.length + hit / 10;
      if (wordingKey !== '' && label.toLowerCase() === wordingKey) value += 2;
      score = Math.max(score, value);
    }
    if (score > 0) scored.push({ name: entry.name, score });
  }
  scored.sort(
    (a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name),
  );
  const names = scored.map((s) => s.name);
  return (current ? [current, ...names] : names).slice(0, limit);
}

// Split ---------------------------------------------------------------

const splitSchema = z.object({
  line: z.uuid(),
  first: z
    .string()
    .trim()
    .min(1)
    .max(LINE_TEXT_MAX)
    .regex(/^[^\n\r]*$/),
  second: z
    .string()
    .trim()
    .min(1)
    .max(LINE_TEXT_MAX)
    .regex(/^[^\n\r]*$/),
});

export type SplitInput = z.infer<typeof splitSchema>;

/** Check a split request. Null when it is not usable. */
export function parseSplit(input: unknown): SplitInput | null {
  const result = splitSchema.safeParse(input);
  return result.success ? result.data : null;
}

/** A first guess at the two parts of a line: "salt and pepper" gives "salt" and "pepper". */
export function guessSplit(text: string): [string, string] {
  const match = /^(.*?\S)\s+(?:and|&|\+)\s+(\S.*)$/i.exec(text.trim());
  if (match) {
    const [, left, right] = match as unknown as [string, string, string];
    return [left, right];
  }
  return [text.trim(), ''];
}

export const SHEET_LIMITS = { ingredient: FIX_LIMITS.ingredient, note: FIX_LIMITS.note } as const;
export { NO_UNIT };
