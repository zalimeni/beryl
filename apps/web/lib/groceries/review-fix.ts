// Check the input of the review step's line fixes. Pure.
//
// Three fixes: set the kind in the catalog ("Buy as… Always" and "Have it"),
// remove a line from its recipe, and put the lines back (Undo). The page sends
// only ids and the text it saw. The actions read the rest fresh.

import type { GroceryBuyAs } from '@beryl/core';
import { MAX_RESTORE_TEXT } from '../recipes/line-removal';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS: readonly GroceryBuyAs[] = ['pantry', 'whole', 'measured'];

const BAD = {
  ok: false,
  message: 'That change is not valid. Reload the page and try again.',
} as const;

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export interface SetKindInput {
  canonicalIngredientId: string;
  kind: GroceryBuyAs;
}

/** A group's catalog id is its key without the "c:" prefix. */
export function catalogIdOf(key: string): string | null {
  return key.startsWith('c:') ? key.slice(2) : null;
}

export function parseSetKind(raw: unknown): Parsed<SetKindInput> {
  if (!isObject(raw)) return BAD;
  const { canonicalIngredientId: id, kind } = raw;
  if (typeof id !== 'string' || !UUID.test(id)) return BAD;
  if (typeof kind !== 'string' || !KINDS.includes(kind as GroceryBuyAs)) return BAD;
  return {
    ok: true,
    value: { canonicalIngredientId: id.toLowerCase(), kind: kind as GroceryBuyAs },
  };
}

export interface RemoveLineInput {
  recipeId: string;
  position: number;
  originalText: string;
}

export function parseRemoveLine(raw: unknown): Parsed<RemoveLineInput> {
  if (!isObject(raw)) return BAD;
  const { recipeId, position, originalText } = raw;
  if (typeof recipeId !== 'string' || !UUID.test(recipeId)) return BAD;
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) return BAD;
  if (typeof originalText !== 'string' || originalText === '') return BAD;
  return { ok: true, value: { recipeId: recipeId.toLowerCase(), position, originalText } };
}

export interface RestoreInput {
  recipeId: string;
  text: string;
}

export function parseRestore(raw: unknown): Parsed<RestoreInput> {
  if (!isObject(raw)) return BAD;
  const { recipeId, text } = raw;
  if (typeof recipeId !== 'string' || !UUID.test(recipeId)) return BAD;
  if (typeof text !== 'string' || text.length > MAX_RESTORE_TEXT) return BAD;
  return { ok: true, value: { recipeId: recipeId.toLowerCase(), text } };
}

/** The result of a fix, as the actions return it. */
export type FixResult =
  | { status: 'ok'; message: string; undoText?: string; recipeId?: string }
  | { status: 'error'; message: string };

/** The confirm line before a line is removed from its recipe. */
export function removeConfirmText(originalText: string, recipeTitle: string): string {
  return `Remove "${originalText}" from ${recipeTitle}? This changes the recipe.`;
}
