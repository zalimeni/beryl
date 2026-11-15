// Parse the small forms of the quick actions and delete. Pure.

import { z } from 'zod';
import { RECIPE_STATUSES } from './options';

const recipeId = z.uuid();
const status = z.enum(RECIPE_STATUSES);
// An empty value clears the rating.
const rating = z
  .string()
  .regex(/^[1-5]?$/)
  .transform((value) => (value === '' ? null : Number(value)));

const schemas = {
  recipeId: z.object({ id: recipeId }),
  status: z.object({ id: recipeId, status }),
  rating: z.object({ id: recipeId, rating }),
} as const;

type SchemaName = keyof typeof schemas;

export type ActionInput<K extends SchemaName> =
  { readonly ok: true; readonly data: z.infer<(typeof schemas)[K]> } | { readonly ok: false };

export function parseActionInput<K extends SchemaName>(
  name: K,
  form: FormData | Readonly<Record<string, unknown>>,
): ActionInput<K> {
  const source = form instanceof FormData ? Object.fromEntries(form) : form;
  const result = schemas[name].safeParse(source);
  return result.success
    ? { ok: true, data: result.data as z.infer<(typeof schemas)[K]> }
    : { ok: false };
}
