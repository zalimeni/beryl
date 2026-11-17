// Check the "Fix reading" form and map it to the database call. Pure.
//
// Server actions are public endpoints, so the action parses the form here
// first. Messages are short sentences for the field. They never echo what
// the person typed.

import { UNIT_TABLE } from '@beryl/core';
import { z } from 'zod';
import { normalizeIngredientName } from '../attention/form-input';
import type { Json } from '../supabase/database.types';

export const FIX_LIMITS = {
  quantityMax: 100_000,
  note: 300,
  ingredient: 100,
} as const;

export const FIX_FIELD_NAMES = ['quantity', 'quantityMax', 'unit', 'ingredient', 'note'] as const;
export type FixFieldName = (typeof FIX_FIELD_NAMES)[number];

/** What the form posts, as text, so it can be shown again after an error. */
export type FixFormValues = Record<FixFieldName, string>;
export type FixFieldErrors = Partial<Record<FixFieldName | 'line', string>>;

/** The unit keys the form offers. The empty value means no unit. */
export const UNIT_KEYS: readonly string[] = UNIT_TABLE.map((unit) => unit.key);

/** The value of the "none" choice in the unit list. */
export const NO_UNIT = '';

/** A stored value as form text. Whole numbers have no trailing zeros. */
export function numberToText(value: number | null): string {
  return value === null ? '' : String(Number(value.toFixed(4)));
}

/** The form values for a stored line. An unknown unit shows as none. */
export function valuesForLine(line: {
  quantity: number | null;
  quantity_max: number | null;
  unit: string | null;
  note: string | null;
  canonical_name: string | null;
}): FixFormValues {
  return {
    quantity: numberToText(line.quantity),
    quantityMax: numberToText(line.quantity_max),
    unit: line.unit !== null && UNIT_KEYS.includes(line.unit) ? line.unit : NO_UNIT,
    ingredient: line.canonical_name ?? '',
    note: line.note ?? '',
  };
}

/** Read the form's text fields. A missing or non-text field is empty. */
export function readFixValues(form: FormData | Readonly<Record<string, unknown>>): FixFormValues {
  const get = (name: string): unknown => (form instanceof FormData ? form.get(name) : form[name]);
  const values = {} as FixFormValues;
  for (const name of FIX_FIELD_NAMES) {
    const value = get(name);
    values[name] = typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  }
  return values;
}

/**
 * Read an amount such as "2", "1.5", "1/2", or "1 1/2". Returns null when the
 * text is not an amount. The result has at most four decimals.
 */
export function parseAmount(raw: string): number | null {
  const text = raw.trim().replace(',', '.');
  let value: number;
  let match: RegExpMatchArray | null;
  if ((match = text.match(/^(\d{1,6})(?:\.(\d{1,4}))?$/))) {
    value = Number(text);
  } else if ((match = text.match(/^(\d{1,6})\s+(\d{1,3})\/(\d{1,3})$/))) {
    const [, whole, top, bottom] = match;
    if (Number(bottom) === 0) return null;
    value = Number(whole) + Number(top) / Number(bottom);
  } else if ((match = text.match(/^(\d{1,3})\/(\d{1,3})$/))) {
    const [, top, bottom] = match;
    if (Number(bottom) === 0) return null;
    value = Number(top) / Number(bottom);
  } else {
    return null;
  }
  return Number(value.toFixed(4));
}

function optionalAmount(label: string) {
  return z.string().transform((raw, ctx) => {
    if (raw.trim() === '') return null;
    const value = parseAmount(raw);
    if (value === null) {
      ctx.addIssue({ code: 'custom', message: `${label} must be a number, such as 2 or 1/2.` });
      return z.NEVER;
    }
    if (value <= 0) {
      ctx.addIssue({ code: 'custom', message: `${label} must be more than zero.` });
      return z.NEVER;
    }
    if (value > FIX_LIMITS.quantityMax) {
      ctx.addIssue({ code: 'custom', message: `${label} is too large.` });
      return z.NEVER;
    }
    return value;
  });
}

const schema = z
  .object({
    quantity: optionalAmount('The amount'),
    quantityMax: optionalAmount('The upper amount'),
    unit: z
      .string()
      .refine(
        (value) => value === NO_UNIT || UNIT_KEYS.includes(value),
        'Choose a unit from the list.',
      )
      .transform((value) => (value === NO_UNIT ? null : value)),
    ingredient: z
      .string()
      .transform(normalizeIngredientName)
      .pipe(
        z.string().max(FIX_LIMITS.ingredient, `Use at most ${FIX_LIMITS.ingredient} characters.`),
      ),
    note: z
      .string()
      .trim()
      .max(FIX_LIMITS.note, `The note must be ${FIX_LIMITS.note} characters or fewer.`)
      .transform((value) => (value === '' ? null : value)),
  })
  .superRefine((value, ctx) => {
    if (value.quantityMax !== null && value.quantity === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantityMax'],
        message: 'Add the lower amount too, or clear the upper amount.',
      });
    } else if (
      value.quantityMax !== null &&
      value.quantity !== null &&
      value.quantityMax < value.quantity
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantityMax'],
        message: 'The upper amount must not be below the lower amount.',
      });
    }
  });

/** A checked reading. The ingredient is still a name. The action looks it up. */
export interface FixReadingInput {
  quantity: number | null;
  quantityMax: number | null;
  unit: string | null;
  /** Lowercase ingredient name, or empty for no ingredient. */
  ingredient: string;
  note: string | null;
}

export type ParsedFixForm =
  | { readonly ok: true; readonly data: FixReadingInput }
  | { readonly ok: false; readonly errors: FixFieldErrors };

export function parseFixForm(values: FixFormValues): ParsedFixForm {
  const result = schema.safeParse(values);
  if (result.success) {
    const data = result.data;
    // Equal ends are one amount, as the parser reads "2-2".
    return {
      ok: true,
      data: {
        ...data,
        quantityMax: data.quantityMax === data.quantity ? null : data.quantityMax,
      },
    };
  }
  const errors: FixFieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && (FIX_FIELD_NAMES as readonly string[]).includes(field)) {
      errors[field as FixFieldName] ??= issue.message;
    }
  }
  return { ok: false, errors };
}

/**
 * The `reading` argument of `fix_ingredient_line`. Every key is sent, so a
 * field the person cleared is cleared in the database.
 */
export function toReadingJson(input: FixReadingInput, canonicalIngredientId: string | null): Json {
  return {
    quantity: input.quantity,
    quantity_max: input.quantityMax,
    unit: input.unit,
    note: input.note,
    canonical_ingredient_id: canonicalIngredientId,
  };
}

const lineId = z.uuid();

/** The hidden line id of a correction form, or null when it is not an id. */
export function parseLineId(form: FormData | Readonly<Record<string, unknown>>): string | null {
  const raw = form instanceof FormData ? form.get('line') : form['line'];
  const result = lineId.safeParse(raw);
  return result.success ? result.data : null;
}

/** State shared by the form and its server action. */
export type FixFormState =
  | { readonly status: 'idle' }
  | { readonly status: 'success'; readonly message: string }
  | {
      readonly status: 'error';
      readonly message: string;
      readonly fieldErrors: FixFieldErrors;
      readonly values: FixFormValues;
    };

export const idleFixForm: FixFormState = { status: 'idle' };

/** State of the "Report wrong reading" form. */
export type ReportState =
  | { readonly status: 'idle' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'reported' };
export const idleReport: ReportState = { status: 'idle' };
