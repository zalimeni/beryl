// The list's bulk status change: read the form and word the result. Pure.

import { z } from 'zod';
import type { RecipeStatus } from '../supabase/types/recipes';
import { MAX_LIMIT } from './filters';
import { RECIPE_STATUSES, STATUS_LABELS } from './options';

/**
 * The most recipes one change may hold. The list shows at most this many, and
 * the database function refuses more.
 */
export const MAX_BULK_RECIPES = MAX_LIMIT;

const schema = z.object({
  ids: z.array(z.uuid()).min(1).max(MAX_BULK_RECIPES),
  status: z.enum(RECIPE_STATUSES),
});

export type BulkStatusInput =
  | { readonly ok: true; readonly ids: string[]; readonly status: RecipeStatus }
  | { readonly ok: false; readonly message: string };

/**
 * Read the ticked `id` boxes and the pressed `status` button. A repeated id
 * counts once. Nothing ticked, a bad id, or too many is refused.
 */
export function parseBulkStatusInput(form: FormData): BulkStatusInput {
  const ids = [...new Set(form.getAll('id'))];
  if (ids.length === 0) return { ok: false, message: 'Select at least one recipe.' };
  const result = schema.safeParse({ ids, status: form.get('status') });
  if (!result.success) {
    return ids.length > MAX_BULK_RECIPES
      ? { ok: false, message: `Select at most ${MAX_BULK_RECIPES} recipes.` }
      : { ok: false, message: 'Choose to try, keep, or retired.' };
  }
  return { ok: true, ids: result.data.ids, status: result.data.status };
}

function recipes(count: number): string {
  return count === 1 ? '1 recipe' : `${count} recipes`;
}

/** The quiet confirmation after a change, such as "Marked 20 recipes as keep." */
export function bulkStatusMessage(
  changed: number,
  requested: number,
  status: RecipeStatus,
): string {
  const label = STATUS_LABELS[status].toLowerCase();
  if (changed === requested) return `Marked ${recipes(changed)} as ${label}.`;
  if (changed === 0) return 'No recipes changed. They may have been deleted.';
  return `Marked ${changed} of ${recipes(requested)} as ${label}. The rest were not found.`;
}

/** What the bar says about the selection, such as "3 selected". */
export function selectionLabel(count: number): string {
  return count === 0 ? 'None selected' : `${count} selected`;
}
