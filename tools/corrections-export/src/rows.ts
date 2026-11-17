import { cleanTextLine, normalizeUnit, type PackageSize } from '@beryl/core';
import { normalizeForSplit } from '@beryl/core/src/ingredients/eval/split';

/*
 * Rows from the export view are typed by household members. Treat them as
 * untrusted: check every type, cap every length, strip control and
 * invisible characters, and drop any row that holds an address or a phone number. A row that
 * fails a check is dropped whole. It is never cut to fit, because a cut
 * reading would be a wrong label.
 */

/** One row of public.fixture_export_lines, every column read as text. */
export interface RawRow {
  original_text: unknown;
  parsed: unknown;
  corrected: unknown;
  kind: unknown;
  parser_version: unknown;
  flag_reasons: unknown;
  created_on: unknown;
}

export const KINDS = [
  'confirmed_right',
  'fixed_reading',
  'matched_ingredient',
  'new_ingredient',
  'reported_wrong',
  'line_edited',
] as const;
export type Kind = (typeof KINDS)[number];

/** Flag reason codes the app can record. Anything else is counted as `other`. */
export const FLAG_REASONS = [
  'no-item',
  'digit-in-item',
  'quantity-missing',
  'unknown-unit',
  'bad-quantity',
  'alternative',
  'multi-item',
  'compound-amount',
  'leftover-words',
  'unmatched-item',
] as const;

export const LIMITS = {
  text: 300,
  item: 200,
  note: 300,
  ingredient: 200,
  json: 4000,
  maxQuantity: 100_000,
} as const;

/** What the parser read, as stored in `parsed`. */
export interface Reading {
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  item: string | null;
  note: string | null;
  packageSize: PackageSize | null;
}

/**
 * The corrected reading. A key that the row did not have is `undefined`,
 * which is not the same as null (a field cleared on purpose).
 */
export interface Corrected {
  quantity?: number | null;
  quantityMax?: number | null;
  unit?: string | null;
  note?: string | null;
  ingredient?: string | null;
}

export interface CleanRow {
  /** The cleaned line. */
  text: string;
  /** The comparison key: trimmed, single-spaced, lowercase. */
  key: string;
  kind: Kind;
  parsed: Reading;
  corrected: Corrected | null;
  /** The parser version, or `other` when it does not look like one. */
  parserVersion: string;
  /** Flag reasons from the closed list. Unknown codes become `other`. */
  flagReasons: string[];
  /** YYYY-MM-DD. */
  createdOn: string;
}

export type Rejection = 'invalid' | 'address' | 'phone' | 'too-long' | 'empty';

class Reject extends Error {
  constructor(readonly reason: Rejection) {
    super(reason);
  }
}

/**
 * A web address, a bare domain, or an email address. Ingredient lines never
 * need one, and an address can point at a person or a site.
 */
const ADDRESS =
  /https?:|www\.|[^\s@]+@[^\s@]+\.[a-z]{2,}|\b[a-z0-9-]+\.(?:com|net|org|io|co|uk|de|fr|au|ca|nz|app|dev|me|info|us|biz|ly|gl)\b/i;

export const hasAddress = (text: string): boolean => ADDRESS.test(text);

/**
 * A run of digits that may start with `+` and may be split by single
 * spaces, dots, dashes, or bracketed groups, such as `(555) 123-4567`.
 */
const DIGIT_RUN = /\+?(?:\(\d+\)|\d)(?:[\s.-]?(?:\(\d+\)|\d))*/g;

/** Digits in a run that make it look like a phone number. */
const PHONE_DIGITS = 7;

/**
 * Seven or more digits in one run. Quantities, sizes, and times stay far
 * below that ("2 x 400 g tins", "bake 180-200", "1/2 tsp"), because a word,
 * a letter, a slash, or a second separator ends the run. The check leans
 * towards dropping: a rare line such as "1000-2000 g" is lost, which costs a
 * fixture. A kept phone number would cost far more.
 */
export const hasPhone = (text: string): boolean =>
  [...text.matchAll(DIGIT_RUN)].some((m) => m[0].replace(/\D/g, '').length >= PHONE_DIGITS);

function text(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Reject('invalid');
  const cleaned = cleanTextLine(value);
  if (cleaned === '') return null;
  if (cleaned.length > max) throw new Reject('too-long');
  if (hasAddress(cleaned)) throw new Reject('address');
  if (hasPhone(cleaned)) throw new Reject('phone');
  return cleaned;
}

function quantity(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Reject('invalid');
  if (value <= 0 || value > LIMITS.maxQuantity) throw new Reject('invalid');
  return value;
}

function unit(value: unknown): string | null {
  const raw = text(value, 40);
  if (raw === null) return null;
  const key = normalizeUnit(raw);
  if (key === null) throw new Reject('invalid');
  return key;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string' || value.length > LIMITS.json) throw new Reject('invalid');
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Reject('invalid');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Reject('invalid');
  }
  return parsed as Record<string, unknown>;
}

function packageSize(value: unknown): PackageSize | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Reject('invalid');
  const size = value as Record<string, unknown>;
  const q = quantity(size.quantity);
  const u = unit(size.unit);
  if (q === null || u === null) throw new Reject('invalid');
  return { quantity: q, unit: u };
}

const lower = (value: string | null): string | null => value?.toLowerCase() ?? null;

function reading(json: unknown): Reading {
  const o = object(json);
  return {
    quantity: quantity(o.quantity),
    quantityMax: quantity(o.quantityMax),
    unit: unit(o.unit),
    item: lower(text(o.item, LIMITS.item)),
    note: text(o.note, LIMITS.note),
    packageSize: packageSize(o.packageSize),
  };
}

function corrected(json: unknown): Corrected | null {
  if (json === null || json === undefined) return null;
  const o = object(json);
  const out: Corrected = {};
  if ('quantity' in o) out.quantity = quantity(o.quantity);
  if ('quantityMax' in o) out.quantityMax = quantity(o.quantityMax);
  if ('unit' in o) out.unit = unit(o.unit);
  if ('note' in o) out.note = text(o.note, LIMITS.note);
  if ('ingredient' in o) out.ingredient = lower(text(o.ingredient, LIMITS.ingredient));
  return out;
}

function flagReasons(value: unknown): string[] {
  if (typeof value !== 'string' || value.length > LIMITS.json) throw new Reject('invalid');
  let list: unknown;
  try {
    list = JSON.parse(value);
  } catch {
    throw new Reject('invalid');
  }
  if (!Array.isArray(list) || list.length > 20) throw new Reject('invalid');
  return list.map((r) =>
    typeof r === 'string' && (FLAG_REASONS as readonly string[]).includes(r) ? r : 'other',
  );
}

function kind(value: unknown): Kind {
  if (typeof value === 'string' && (KINDS as readonly string[]).includes(value)) {
    return value as Kind;
  }
  throw new Reject('invalid');
}

function date(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Reject('invalid');
  return value;
}

const version = (value: unknown): string =>
  typeof value === 'string' && /^[A-Za-z0-9._-]{1,40}$/.test(value) ? value : 'other';

/** Check and clean one row. Returns the clean row, or why it was dropped. */
export function cleanRow(row: RawRow): CleanRow | { rejected: Rejection } {
  try {
    const line = text(row.original_text, LIMITS.text);
    if (line === null) throw new Reject('empty');
    return {
      text: line,
      key: normalizeForSplit(line),
      kind: kind(row.kind),
      parsed: reading(row.parsed),
      corrected: corrected(row.corrected),
      parserVersion: version(row.parser_version),
      flagReasons: flagReasons(row.flag_reasons),
      createdOn: date(row.created_on),
    };
  } catch (error) {
    if (error instanceof Reject) return { rejected: error.reason };
    throw error;
  }
}
