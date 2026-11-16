// Validation for the recipe editor form. Pure, so it is unit tested.
//
// Server actions are public endpoints: always parse their input here, even
// when the form in the page looks safe. Errors are short sentences meant to
// be shown next to the field.

import { normalizeTag, splitTagText, TAG_LIMITS } from '@beryl/core';
import { z } from 'zod';
import type { RecipeRole, RecipeStatus } from '../supabase/types/recipes';
import { DEFAULT_ROLE, DEFAULT_STATUS, RECIPE_ROLES, RECIPE_STATUSES } from './options';

export const LIMITS = {
  title: 200,
  sourceName: 200,
  sourceUrl: 2000,
  notes: 10_000,
  ingredientsText: 20_000,
  ingredientLines: 300,
  stepsText: 20_000,
  servings: 1000,
  minutes: 10_080,
  tagsText: 1000,
} as const;

/** Names of the form fields, as used in `name` attributes and error maps. */
export const FIELD_NAMES = [
  'title',
  'sourceName',
  'sourceUrl',
  'servings',
  'activeMinutes',
  'unattendedMinutes',
  'role',
  'status',
  'rating',
  'notes',
  'ingredients',
  'steps',
  'tags',
  'excludeFromFixtures',
] as const;
export type FieldName = (typeof FIELD_NAMES)[number];

/**
 * What a form posts: every field as text, so it can be shown again. The
 * checkbox `excludeFromFixtures` is "on" when ticked and empty when not.
 */
export type RecipeFormValues = Record<FieldName, string>;

export type FieldErrors = Partial<Record<FieldName, string>>;

/** A recipe as the editor submits it, after cleaning. */
export interface RecipeInput {
  title: string;
  sourceName: string | null;
  sourceUrl: string | null;
  servings: number | null;
  activeMinutes: number | null;
  unattendedMinutes: number | null;
  role: RecipeRole;
  status: RecipeStatus;
  rating: number | null;
  notes: string | null;
  /** The ingredients textarea, as typed. */
  ingredients: string;
  /** The steps textarea, as typed. */
  steps: string;
  /** Cleaned tags: lowercase, no repeats, in the order typed. */
  tags: string[];
  /** Keep this recipe's lines out of shared test data. */
  excludeFromFixtures: boolean;
}

export const emptyValues: RecipeFormValues = {
  title: '',
  sourceName: '',
  sourceUrl: '',
  servings: '',
  activeMinutes: '',
  unattendedMinutes: '',
  role: DEFAULT_ROLE,
  status: DEFAULT_STATUS,
  rating: '',
  notes: '',
  ingredients: '',
  steps: '',
  tags: '',
  excludeFromFixtures: '',
};

/** Read every field from a form as text. A missing or non-text field is "". */
export function readFormValues(
  form: FormData | Readonly<Record<string, unknown>>,
): RecipeFormValues {
  const get = (name: string): unknown => (form instanceof FormData ? form.get(name) : form[name]);
  const values = { ...emptyValues };
  for (const name of FIELD_NAMES) {
    const value = get(name);
    // Line endings are made uniform so length limits do not depend on the browser.
    values[name] = typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  }
  return values;
}

const optionalText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .transform((value) => (value === '' ? null : value));

function optionalWholeNumber(label: string, min: number, max: number) {
  return z.string().transform((raw, ctx) => {
    const value = raw.trim();
    if (value === '') return null;
    if (!/^\d{1,6}$/.test(value)) {
      ctx.addIssue({ code: 'custom', message: `${label} must be a whole number.` });
      return z.NEVER;
    }
    const number = Number(value);
    if (number < min || number > max) {
      ctx.addIssue({ code: 'custom', message: `${label} must be between ${min} and ${max}.` });
      return z.NEVER;
    }
    return number;
  });
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const sourceUrl = z
  .string()
  .trim()
  .max(LIMITS.sourceUrl, 'The web address is too long.')
  .transform((value, ctx) => {
    if (value === '') return null;
    if (!isHttpUrl(value)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a full web address that starts with http:// or https://.',
      });
      return z.NEVER;
    }
    return value;
  });

/**
 * The tags field: tags separated by commas. Each is cleaned with the shared
 * tag rules (lowercase, single spaces). Repeats are merged. A tag that is
 * too long, or too many tags, is an error rather than being dropped, because
 * the person can fix it.
 */
const tags = z
  .string()
  .max(LIMITS.tagsText, `The tags must be ${LIMITS.tagsText} characters or fewer.`)
  .transform((text, ctx) => {
    const cleaned: string[] = [];
    for (const part of splitTagText(text)) {
      const tag = normalizeTag(part);
      if (tag === null) {
        // A tag is refused for its length, or for a control character,
        // which a person cannot type in the field.
        ctx.addIssue({
          code: 'custom',
          message: `Keep each tag to ${TAG_LIMITS.length} characters or fewer.`,
        });
        return z.NEVER;
      }
      if (!cleaned.includes(tag)) cleaned.push(tag);
    }
    if (cleaned.length > TAG_LIMITS.tags) {
      ctx.addIssue({ code: 'custom', message: `Use at most ${TAG_LIMITS.tags} tags.` });
      return z.NEVER;
    }
    return cleaned;
  });

const schema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Enter a title.')
    .max(LIMITS.title, `The title must be ${LIMITS.title} characters or fewer.`),
  sourceName: optionalText('The source name', LIMITS.sourceName),
  sourceUrl,
  servings: optionalWholeNumber('Servings', 1, LIMITS.servings),
  activeMinutes: optionalWholeNumber('Active minutes', 0, LIMITS.minutes),
  unattendedMinutes: optionalWholeNumber('Unattended minutes', 0, LIMITS.minutes),
  role: z.enum(RECIPE_ROLES, 'Choose prep, quick, or either.'),
  status: z.enum(RECIPE_STATUSES, 'Choose to try, keep, or retired.'),
  rating: z.string().transform((raw, ctx) => {
    const value = raw.trim();
    if (value === '') return null;
    if (!/^[1-5]$/.test(value)) {
      ctx.addIssue({ code: 'custom', message: 'Choose a rating from 1 to 5, or none.' });
      return z.NEVER;
    }
    return Number(value);
  }),
  notes: optionalText('The notes', LIMITS.notes),
  ingredients: z
    .string()
    .max(
      LIMITS.ingredientsText,
      `The ingredients must be ${LIMITS.ingredientsText} characters or fewer.`,
    )
    .refine(
      (text) =>
        text.split('\n').filter((line) => line.trim() !== '').length <= LIMITS.ingredientLines,
      `Use at most ${LIMITS.ingredientLines} ingredient lines.`,
    ),
  steps: z
    .string()
    .max(LIMITS.stepsText, `The steps must be ${LIMITS.stepsText} characters or fewer.`),
  tags,
  // A ticked checkbox posts "on". Anything else, including no value, is off.
  excludeFromFixtures: z.string().transform((value) => value === 'on'),
});

export type ParsedRecipeForm =
  | { readonly ok: true; readonly data: RecipeInput }
  | { readonly ok: false; readonly errors: FieldErrors };

/**
 * Check form values. On failure, return one friendly message per bad field.
 * Messages never echo what the person typed.
 */
export function parseRecipeForm(values: RecipeFormValues): ParsedRecipeForm {
  const result = schema.safeParse(values);
  if (result.success) return { ok: true, data: result.data };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && (FIELD_NAMES as readonly string[]).includes(field)) {
      errors[field as FieldName] ??= issue.message;
    }
  }
  return { ok: false, errors };
}
