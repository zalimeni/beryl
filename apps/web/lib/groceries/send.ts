import 'server-only';
import type { Json } from '../supabase/database.types';
import { createGroceriesClient } from './db';

/** How a line is bought. The same three values as the `grocery_buy_as` enum. */
export type SendBuyAs = 'pantry' | 'whole' | 'measured';

/**
 * One reviewed line for `grocery_queue_send`. It comes from a group of
 * `buildGroceryDraft` (`@beryl/core`): `title` is the group name,
 * `itemNorm` is the normalised item text (lower case, singular), for a
 * catalog group too, never the catalog id, and `mergeInto` is
 * `existing.lineId` when `existing.action` is `merge`.
 *
 * Merging replaces. A draft group holds only this send's amounts. For a
 * merge, send the combined amounts (the open line's `amounts` plus the
 * group's, through `sumAmounts`) and the combined `amountText`. The
 * function stores what it is given.
 */
export interface SendGroceryLine {
  canonicalIngredientId?: string | null;
  itemNorm: string;
  title: string;
  buyAs: SendBuyAs;
  /** Null for `whole`. For `pantry`, null unless the person ticked "include amount". */
  amountText?: string | null;
  amounts: { quantity: number; unit: string | null }[];
  /** At least one, at most 50. */
  recipeIds: string[];
  mergeInto?: string | null;
}

export interface SendGroceryCounts {
  readonly queued: number;
  readonly merged: number;
  readonly skipped: number;
}

export type SendGroceryResult =
  ({ readonly ok: true } & SendGroceryCounts) | { readonly ok: false; readonly message: string };

const PG_INVALID_PARAMETER = '22023';
const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_INSUFFICIENT_PRIVILEGE = '42501';

/** A short message for a failed send. Unexpected errors are logged by code only. */
export function describeSendError(error: { code?: string }): string {
  switch (error.code) {
    case PG_INSUFFICIENT_PRIVILEGE:
      return 'You do not have permission to send grocery lines.';
    case PG_FOREIGN_KEY_VIOLATION:
      return 'A recipe or ingredient in the list was not found. It may have been deleted. Reload the page and try again.';
    case PG_INVALID_PARAMETER:
      return 'Some of those lines are not valid. Check them and try again.';
    default:
      console.error('send grocery lines failed', { code: error.code });
      return 'Something went wrong. Try again.';
  }
}

function isCounts(value: unknown): value is SendGroceryCounts {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return ['queued', 'merged', 'skipped'].every((k) => Number.isInteger(v[k]));
}

/**
 * Queue the reviewed lines in one call (#296). The database writes new
 * lines, merges into pending ones, skips open whole and pantry items, and
 * links the recipes, all in one transaction: a failure leaves nothing
 * behind. Members only.
 */
export async function sendGroceryLines(
  lines: readonly SendGroceryLine[],
): Promise<SendGroceryResult> {
  const supabase = await createGroceriesClient();
  const { data, error } = await supabase.rpc('grocery_queue_send', {
    p_lines: lines as unknown as Json,
  });
  if (error) return { ok: false, message: describeSendError(error) };
  if (!isCounts(data)) {
    console.error('send grocery lines failed', { code: 'bad-response' });
    return { ok: false, message: describeSendError({}) };
  }
  return { ok: true, queued: data.queued, merged: data.merged, skipped: data.skipped };
}
