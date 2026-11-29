// Check what "Add to groceries" sends to the basket (#390). Pure.

import { BATCHES, BASKET_LIMIT, type BasketEntry } from '@beryl/core';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ParsedBasketAdd = { ok: true; entries: BasketEntry[] } | { ok: false; message: string };

const BAD = {
  ok: false,
  message: 'That could not be added. Reload the page and try again.',
} as const;

/**
 * The recipes to add, each with a batch (one of the five sizes). Anything
 * odd is refused: a bad id, a bad batch, a repeated recipe, none, or more
 * than the basket holds.
 */
export function parseBasketAdd(raw: unknown): ParsedBasketAdd {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > BASKET_LIMIT) return BAD;
  const seen = new Set<string>();
  const entries: BasketEntry[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return BAD;
    const { recipeId, batch } = item as Record<string, unknown>;
    if (typeof recipeId !== 'string' || !UUID.test(recipeId)) return BAD;
    if (typeof batch !== 'number' || !BATCHES.includes(batch)) return BAD;
    const id = recipeId.toLowerCase();
    if (seen.has(id)) return BAD;
    seen.add(id);
    entries.push({ recipeId: id, batch });
  }
  return { ok: true, entries };
}

/** A recipe id from the take-out button, or null. */
export function parseBasketRecipeId(raw: unknown): string | null {
  return typeof raw === 'string' && UUID.test(raw) ? raw.toLowerCase() : null;
}
