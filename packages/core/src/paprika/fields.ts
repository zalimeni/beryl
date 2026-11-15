// The part of a Paprika recipe this import reads. Pure.
//
// A Paprika export holds much more: photos as base64 text, categories,
// nutrition, a hash, and more. The browser keeps only these twelve fields and
// drops the rest as soon as an entry is parsed. So a photo never goes on to
// memory-heavy steps, and never goes to the server.

import { PAPRIKA_LIMITS } from './limits';

/** A value this import accepts: text, a number, or nothing. */
export type PaprikaValue = string | number | null;

/** The fields read from a Paprika recipe. The names are Paprika's own. */
export interface PaprikaFields {
  name: PaprikaValue;
  ingredients: PaprikaValue;
  directions: PaprikaValue;
  notes: PaprikaValue;
  description: PaprikaValue;
  servings: PaprikaValue;
  prep_time: PaprikaValue;
  cook_time: PaprikaValue;
  total_time: PaprikaValue;
  source: PaprikaValue;
  source_url: PaprikaValue;
  rating: PaprikaValue;
}

/** The longest text kept for each field. Longer text is cut. */
export const PAPRIKA_FIELD_MAX: Readonly<Record<keyof PaprikaFields, number>> = {
  name: PAPRIKA_LIMITS.rawShort,
  ingredients: PAPRIKA_LIMITS.rawLines,
  directions: PAPRIKA_LIMITS.rawLines,
  notes: PAPRIKA_LIMITS.rawNotes,
  description: PAPRIKA_LIMITS.rawDescription,
  servings: PAPRIKA_LIMITS.rawShort,
  prep_time: PAPRIKA_LIMITS.rawShort,
  cook_time: PAPRIKA_LIMITS.rawShort,
  total_time: PAPRIKA_LIMITS.rawShort,
  source: PAPRIKA_LIMITS.rawShort,
  source_url: PAPRIKA_LIMITS.rawShort,
  rating: PAPRIKA_LIMITS.rawShort,
};

export const PAPRIKA_FIELD_NAMES = Object.keys(PAPRIKA_FIELD_MAX) as (keyof PaprikaFields)[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Cut text to `max` UTF-16 units without splitting a surrogate pair. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** Read one value. Only text and finite numbers count: anything else is null. */
export function pickValue(value: unknown, max: number): PaprikaValue {
  if (typeof value === 'string') return clip(value, max);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

/**
 * Keep only the fields this import reads. Returns null when the value is not
 * a plain object. Each field is read only if the object has it itself, so a
 * hostile `__proto__` key has no effect. Text is cut to its limit. A value of
 * any other type becomes null.
 */
export function pickPaprikaFields(value: unknown): PaprikaFields | null {
  if (!isRecord(value)) return null;
  const fields = {} as Record<keyof PaprikaFields, PaprikaValue>;
  for (const name of PAPRIKA_FIELD_NAMES) {
    fields[name] = Object.hasOwn(value, name)
      ? pickValue(value[name], PAPRIKA_FIELD_MAX[name])
      : null;
  }
  return fields;
}
