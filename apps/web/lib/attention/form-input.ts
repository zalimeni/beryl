// Parse the small forms on the needs-attention page. Pure.
//
// Server actions are public endpoints, so every action parses its input here
// first, even when the form in the page looks safe.

import { z } from 'zod';
import { FOOD_GROUPS, SHELF_LIFE_CLASSES } from './ingredient-options';

export const INGREDIENT_NAME_MAX = 100;

/** Lowercase, trim, and collapse runs of spaces. The database needs lowercase. */
export function normalizeIngredientName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

const uuid = z.uuid();

// A checkbox is present as "on" when ticked and missing when not.
const checkbox = z
  .string()
  .optional()
  .transform((value) => value !== undefined && value !== '');

const ingredientName = z
  .string()
  .transform(normalizeIngredientName)
  .pipe(
    z
      .string()
      .min(1, 'Type an ingredient name.')
      .max(INGREDIENT_NAME_MAX, `Use at most ${INGREDIENT_NAME_MAX} characters.`)
      // Control characters have no place in a name.
      // eslint-disable-next-line no-control-regex
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Use letters and numbers only.'),
  );

const schemas = {
  lineId: z.object({ line: uuid }),
  match: z.object({ line: uuid, ingredient: ingredientName, remember: checkbox }),
  create: z.object({
    line: uuid,
    name: ingredientName,
    foodGroup: z.enum(FOOD_GROUPS),
    shelfLife: z.enum(SHELF_LIFE_CLASSES),
    remember: checkbox,
  }),
  item: z.object({ id: uuid }),
} as const;

export type FormName = keyof typeof schemas;

export type FormInput<K extends FormName> =
  | { readonly ok: true; readonly data: z.infer<(typeof schemas)[K]> }
  | { readonly ok: false; readonly message: string };

/** The first problem, in words. Never echoes the input. */
function firstMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  const field = String(issue?.path[0] ?? '');
  // A bad id or choice is not something the person typed, so keep it generic.
  if (field === 'ingredient' || field === 'name') return issue?.message ?? 'Check the name.';
  return 'That did not look right. Reload the page and try again.';
}

export function parseForm<K extends FormName>(
  name: K,
  form: FormData | Readonly<Record<string, unknown>>,
): FormInput<K> {
  const source = form instanceof FormData ? Object.fromEntries(form) : form;
  const result = schemas[name].safeParse(source);
  return result.success
    ? { ok: true, data: result.data as z.infer<(typeof schemas)[K]> }
    : { ok: false, message: firstMessage(result.error) };
}
