// Input validation for the household, preferences, and notes forms. Pure, so
// it is unit tested. Server actions are public endpoints: always parse their
// input here before use, even when the form in the page looks safe.
//
// The ranges below mirror the database check constraints. The database still
// enforces them. The checks here exist to give friendly field messages.
//
// Nothing here holds a household value. A limit in this file is a rule of
// the data (for example "at least 1"), never a choice a household made.

import {
  canonicalTimeZone,
  normalizeText,
  STOCK_CHECK_DAYS_MAX,
  STOCK_CHECK_DAYS_MIN,
  STOCK_MODES,
} from '@beryl/core';
import { z } from 'zod';
import type { FieldErrors } from './state';

/** Largest value a Postgres `integer` column holds. */
const MAX_INT = 2_147_483_647;

export const OPTION_COUNT_MIN = 3;
export const OPTION_COUNT_MAX = 5;
export const TEXT_MAX_LENGTH = 500;
/** Longer than any canonical ingredient name; stops absurd input early. */
const INGREDIENT_NAME_MAX_LENGTH = 200;

export const RULE_TYPES = ['reduce', 'avoid_as_main'] as const;
export const NOTE_EXPIRY_CHOICES = ['this_week', 'next_week'] as const;

export type ParseResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly errors: FieldErrors };

type Input = FormData | Readonly<Record<string, unknown>>;

/**
 * Turn form input into a plain record. Fields named in `multi` collect every
 * value into an array, which is how a group of checkboxes arrives.
 */
function readForm(input: Input, multi: readonly string[] = []): Record<string, unknown> {
  if (!(input instanceof FormData)) return { ...input };
  const record: Record<string, unknown> = {};
  for (const key of new Set(input.keys())) {
    record[key] = multi.includes(key) ? input.getAll(key) : input.get(key);
  }
  return record;
}

/** Collect the first message for each field. Never includes the input. */
function toErrors(error: z.ZodError): FieldErrors {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    errors[field] ??= issue.message;
  }
  return errors;
}

function run<S extends z.ZodType>(schema: S, record: unknown): ParseResult<z.output<S>> {
  const result = schema.safeParse(record);
  return result.success
    ? { ok: true, data: result.data }
    : { ok: false, errors: toErrors(result.error) };
}

/** A missing field counts as an empty one. */
const orEmpty = (value: unknown) => value ?? '';

/** Read a whole number of at least `min`, or null if the text is not one. */
function readWholeNumber(value: string, min: number): number | null {
  const number = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  return Number.isSafeInteger(number) && number >= min && number <= MAX_INT ? number : null;
}

/** A whole number of at least `min`. An empty field becomes null. */
function optionalWholeNumber(label: string, min: number) {
  const bad = `${label} must be a whole number of ${min} or more.`;
  return z.preprocess(
    orEmpty,
    z
      .string({ error: bad })
      .trim()
      .transform((value, ctx): number | null => {
        if (value === '') return null;
        const number = readWholeNumber(value, min);
        if (number === null) {
          ctx.issues.push({ code: 'custom', message: bad, input: value });
          return z.NEVER;
        }
        return number;
      }),
  );
}

/** A whole number of at least `min`. An empty field is an error. */
function requiredWholeNumber(label: string, min: number) {
  const bad = `${label} must be a whole number of ${min} or more.`;
  return z.preprocess(
    orEmpty,
    z
      .string({ error: bad })
      .trim()
      .transform((value, ctx): number => {
        const number = readWholeNumber(value, min);
        if (number === null) {
          const message = value === '' ? `Enter ${label.toLowerCase()}.` : bad;
          ctx.issues.push({ code: 'custom', message, input: value });
          return z.NEVER;
        }
        return number;
      }),
  );
}

/** An ISO weekday, 1 to 7, or null when empty. */
const optionalWeekday = (label: string) =>
  z.preprocess(
    orEmpty,
    z
      .string({ error: `Choose a weekday for ${label}.` })
      .trim()
      .transform((value, ctx): number | null => {
        if (value === '') return null;
        if (!/^[1-7]$/.test(value)) {
          ctx.issues.push({
            code: 'custom',
            message: `Choose a weekday for ${label}.`,
            input: value,
          });
          return z.NEVER;
        }
        return Number(value);
      }),
  );

/** A set of weekday numbers, from checkbox values. Sorted, with repeats dropped. */
const weekdaySet = z.preprocess(
  (value) => value ?? [],
  z
    .array(z.string(), { error: 'Choose weekdays from the list.' })
    .transform((values, ctx): number[] => {
      const days = new Set<number>();
      for (const value of values) {
        if (!/^[1-7]$/.test(value)) {
          ctx.issues.push({
            code: 'custom',
            message: 'Choose weekdays from the list.',
            input: value,
          });
          return z.NEVER;
        }
        days.add(Number(value));
      }
      return [...days].sort((a, b) => a - b);
    }),
);

export const TIME_ZONE_MESSAGE = 'Choose a time zone from the list, or leave it empty for UTC.';

/** A time zone name, saved as its canonical name, or null when empty. Aliases and case differences are accepted. */
const optionalTimeZone = z.preprocess(
  orEmpty,
  z
    .string({ error: TIME_ZONE_MESSAGE })
    .trim()
    .transform((value, ctx): string | null => {
      if (value === '') return null;
      const zone = canonicalTimeZone(value);
      if (zone === null) {
        ctx.issues.push({ code: 'custom', message: TIME_ZONE_MESSAGE, input: value });
        return z.NEVER;
      }
      return zone;
    }),
);

const householdSchema = z.object({
  adults: optionalWholeNumber('Adults', 0),
  children: optionalWholeNumber('Children', 0),
  minServings: optionalWholeNumber('Minimum servings', 1),
  activeMinutesLimit: optionalWholeNumber('Active time limit', 1),
  cookingDays: weekdaySet,
  planningDay: optionalWeekday('the planning day'),
  timezone: optionalTimeZone,
  optionCount: z.preprocess(
    orEmpty,
    z
      .string({ error: optionCountMessage() })
      .trim()
      .transform((value, ctx): number => {
        const number = /^\d+$/.test(value) ? Number(value) : Number.NaN;
        if (!Number.isInteger(number) || number < OPTION_COUNT_MIN || number > OPTION_COUNT_MAX) {
          ctx.issues.push({ code: 'custom', message: optionCountMessage(), input: value });
          return z.NEVER;
        }
        return number;
      }),
  ),
  recencyWindowDays: requiredWholeNumber('Recency window', 1),
  // A checkbox: present ('on') when ticked, missing when not.
  askLeftovers: z.preprocess((value) => value === 'on' || value === 'true', z.boolean()),
  // A missing value means the default, so an older form keeps working.
  stockMode: z.preprocess(
    (value) => (value === undefined || value === '' ? 'smart' : value),
    z.enum(STOCK_MODES, { error: 'Choose Smart, Always ask, or Never ask.' }),
  ),
  stockCheckDays: z.preprocess(
    orEmpty,
    z
      .string({ error: stockCheckMessage() })
      .trim()
      .transform((value, ctx): number => {
        const number = readWholeNumber(value, STOCK_CHECK_DAYS_MIN);
        if (number === null || number > STOCK_CHECK_DAYS_MAX) {
          ctx.issues.push({ code: 'custom', message: stockCheckMessage(), input: value });
          return z.NEVER;
        }
        return number;
      }),
  ),
});

function stockCheckMessage(): string {
  return `Choose a whole number of days from ${STOCK_CHECK_DAYS_MIN} to ${STOCK_CHECK_DAYS_MAX}.`;
}

function optionCountMessage(): string {
  return `Choose a number from ${OPTION_COUNT_MIN} to ${OPTION_COUNT_MAX}.`;
}

export type HouseholdSettingsInput = z.output<typeof householdSchema>;

/** Field names the household form submits, for reading and echoing values. */
export const HOUSEHOLD_FIELDS = [
  'adults',
  'children',
  'minServings',
  'activeMinutesLimit',
  'cookingDays',
  'planningDay',
  'timezone',
  'optionCount',
  'recencyWindowDays',
  'stockCheckDays',
  'askLeftovers',
  'stockMode',
] as const;

export function parseHouseholdForm(input: Input): ParseResult<HouseholdSettingsInput> {
  return run(householdSchema, readForm(input, ['cookingDays']));
}

/** Text of 1 to 500 characters after trimming. The database counts characters, not bytes. */
function boundedText(emptyMessage: string, tooLongMessage: string) {
  return z.preprocess(
    orEmpty,
    z
      .string({ error: emptyMessage })
      .trim()
      .min(1, emptyMessage)
      .refine((value) => [...value].length <= TEXT_MAX_LENGTH, tooLongMessage),
  );
}

const uuid = z.preprocess(orEmpty, z.uuid({ error: 'That item was not found.' }));

const preferenceFields = {
  ruleText: boundedText(
    'Enter the preference.',
    `The preference can be at most ${TEXT_MAX_LENGTH} characters.`,
  ),
  // The person picks an ingredient by name. The action looks the name up.
  ingredient: z.preprocess(
    orEmpty,
    z
      .string({ error: 'Choose an ingredient from the list.' })
      .transform((value) => normalizeText(value))
      .refine(
        (value) => value.length <= INGREDIENT_NAME_MAX_LENGTH,
        'Choose an ingredient from the list.',
      )
      .transform((value): string | null => (value === '' ? null : value)),
  ),
  ruleType: z.preprocess(
    orEmpty,
    z
      .string({ error: 'Choose a rule type from the list.' })
      .trim()
      .transform((value, ctx): (typeof RULE_TYPES)[number] | null => {
        if (value === '') return null;
        if (!(RULE_TYPES as readonly string[]).includes(value)) {
          ctx.issues.push({
            code: 'custom',
            message: 'Choose a rule type from the list.',
            input: value,
          });
          return z.NEVER;
        }
        return value as (typeof RULE_TYPES)[number];
      }),
  ),
};

/** A rule type only makes sense for a rule about an ingredient. */
function requireIngredientForRuleType(
  value: { ingredient: string | null; ruleType: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.ruleType !== null && value.ingredient === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['ruleType'],
      message: 'Choose an ingredient to use a rule type.',
    });
  }
}

const preferenceSchema = z.object(preferenceFields).superRefine(requireIngredientForRuleType);
const preferenceEditSchema = z
  .object({ id: uuid, ...preferenceFields })
  .superRefine(requireIngredientForRuleType);

export type PreferenceInput = z.output<typeof preferenceSchema>;
export type PreferenceEditInput = z.output<typeof preferenceEditSchema>;

export const PREFERENCE_FIELDS = ['ruleText', 'ingredient', 'ruleType'] as const;

export function parsePreferenceForm(input: Input): ParseResult<PreferenceInput> {
  return run(preferenceSchema, readForm(input));
}

export function parsePreferenceEditForm(input: Input): ParseResult<PreferenceEditInput> {
  return run(preferenceEditSchema, readForm(input));
}

const togglePreferenceSchema = z.object({
  id: uuid,
  active: z.preprocess(
    orEmpty,
    z
      .enum(['true', 'false'], { error: 'Choose on or off.' })
      .transform((value) => value === 'true'),
  ),
});

export function parseTogglePreferenceForm(
  input: Input,
): ParseResult<z.output<typeof togglePreferenceSchema>> {
  return run(togglePreferenceSchema, readForm(input));
}

const idSchema = z.object({ id: uuid });

/** For delete forms, which send only an id. */
export function parseIdForm(input: Input): ParseResult<z.output<typeof idSchema>> {
  return run(idSchema, readForm(input));
}

const noteSchema = z.object({
  noteText: boundedText(
    'Enter the note.',
    `The note can be at most ${TEXT_MAX_LENGTH} characters.`,
  ),
  expiry: z.preprocess(
    orEmpty,
    z.enum(NOTE_EXPIRY_CHOICES, { error: 'Choose this week or next week.' }),
  ),
});

export type NoteInput = z.output<typeof noteSchema>;

export const NOTE_FIELDS = ['noteText', 'expiry'] as const;

export function parseNoteForm(input: Input): ParseResult<NoteInput> {
  return run(noteSchema, readForm(input));
}

/** Copy the named fields of a form as plain text, to show them again after an error. */
export function echoValues(
  input: FormData,
  fields: readonly string[],
  multi: readonly string[] = [],
): Record<string, string | string[]> {
  const values: Record<string, string | string[]> = {};
  for (const field of fields) {
    if (multi.includes(field)) {
      values[field] = input.getAll(field).filter((v): v is string => typeof v === 'string');
    } else {
      const value = input.get(field);
      if (typeof value === 'string') values[field] = value;
    }
  }
  return values;
}
