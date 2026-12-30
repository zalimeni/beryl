// The list's bulk status and tag changes: read the form and word the result.
// Pure.

import { courseForTag, normalizeTag, TAG_LIMITS } from '@beryl/core';
import { z } from 'zod';
import type { FormState } from '../forms';
import type { RecipeStatus } from './types';
import { MAX_LIMIT } from './filters';
import { RECIPE_STATUSES, STATUS_LABELS } from './options';

/**
 * The most recipes one database call may hold. `set_recipes_status` refuses
 * more, so a larger change goes in batches of this size.
 */
export const BULK_BATCH_SIZE = 200;

/** The most recipes one change may select: everything the list can show. */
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
      : { ok: false, message: 'Choose to try or keep.' };
  }
  return { ok: true, ids: result.data.ids, status: result.data.status };
}

/** A result of the select bar. `tag` is set after a tag change, for its link. */
export type BulkState = FormState & { readonly tag?: string };

export type BulkTagInput =
  | {
      readonly ok: true;
      readonly ids: string[];
      readonly tag: string;
      /** True to add the tag, false to remove it. */
      readonly present: boolean;
    }
  | { readonly ok: false; readonly message: string };

const tagSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(MAX_BULK_RECIPES),
  tagAction: z.enum(['add', 'remove']),
});

/**
 * Read the ticked `id` boxes, the `tag` box, and the pressed `tagAction`
 * button. The tag is cleaned with the editor's rules. The editor turns a tag
 * that is a course word into that course. A bulk change never touches
 * courses, so adding one is refused. Removing one is allowed: it only takes
 * a tag away.
 */
export function parseBulkTagInput(form: FormData): BulkTagInput {
  const ids = [...new Set(form.getAll('id'))];
  if (ids.length === 0) return { ok: false, message: 'Select at least one recipe.' };
  const result = tagSchema.safeParse({ ids, tagAction: form.get('tagAction') });
  if (!result.success) {
    return ids.length > MAX_BULK_RECIPES
      ? { ok: false, message: `Select at most ${MAX_BULK_RECIPES} recipes.` }
      : { ok: false, message: 'Something went wrong. Try again.' };
  }
  const raw = form.get('tag');
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (text === '') return { ok: false, message: 'Type a tag.' };
  if (text.includes(',')) {
    return { ok: false, message: 'Type one tag. A tag cannot have a comma.' };
  }
  const tag = normalizeTag(text);
  if (tag === null) {
    return { ok: false, message: `Keep the tag to ${TAG_LIMITS.length} characters or fewer.` };
  }
  const present = result.data.tagAction === 'add';
  if (present && courseForTag(tag) !== null) {
    return {
      ok: false,
      message: `\u201c${tag}\u201d is a course, not a tag. Set courses in the recipe editor.`,
    };
  }
  return { ok: true, ids: result.data.ids, tag, present };
}

/** The confirmation after a tag change, such as "Added “quick” to 3 recipes." */
export function bulkTagMessage(
  changed: number,
  requested: number,
  tag: string,
  present: boolean,
): string {
  const name = `\u201c${tag}\u201d`;
  if (changed === 0) {
    return present
      ? `No change. None of these recipes needed ${name} added.`
      : `No change. None of these recipes had ${name}.`;
  }
  const done = present
    ? `Added ${name} to ${recipes(changed)}.`
    : `Removed ${name} from ${recipes(changed)}.`;
  if (changed === requested) return done;
  return `${done} The rest ${present ? 'already had it' : 'did not have it'} or were not found.`;
}

/** Split ids into batches of at most `size`, in order. No ids, no batches. */
export function batchIds(ids: readonly string[], size = BULK_BATCH_SIZE): string[][] {
  const batches: string[][] = [];
  for (let start = 0; start < ids.length; start += size) {
    batches.push(ids.slice(start, start + size));
  }
  return batches;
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
