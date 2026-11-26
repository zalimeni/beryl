// Check the input of the review step's line fixes. Pure.
//
// Four fixes: set the kind in the catalog ("Buy as… Always"), set it for one
// recipe's lines ("Just this recipe"), remove a line from its recipe, and put the lines back (Undo). The page sends
// only ids and the text it saw. The actions read the rest fresh.

import type { GroceryBuyAs } from '@beryl/core';
import { KIND_LABELS } from './review-view';
import { isBuyAsKind } from '../recipes/buy-as-overrides';
import { MAX_RESTORE_TEXT, type RemovedLine } from '../recipes/line-removal';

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

/** The most lines of one recipe that one "Just this recipe" change names. */
export const MAX_LINE_KINDS = 50;

export interface LineKindInput {
  recipeId: string;
  /** The lines of that recipe in the group, with the text the page saw. */
  lines: { position: number; originalText: string }[];
  /** Null clears the override ("Clear for this recipe"). */
  kind: GroceryBuyAs | null;
}

/** "Buy as… Just this recipe": the kind goes on the lines of one recipe (#304). */
export function parseLineKind(raw: unknown): Parsed<LineKindInput> {
  if (!isObject(raw)) return BAD;
  const { recipeId, lines, kind } = raw;
  if (typeof recipeId !== 'string' || !UUID.test(recipeId)) return BAD;
  if (kind !== null && (typeof kind !== 'string' || !KINDS.includes(kind as GroceryBuyAs))) {
    return BAD;
  }
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINE_KINDS) return BAD;
  const parsed: LineKindInput['lines'] = [];
  for (const l of lines) {
    if (!isObject(l)) return BAD;
    const { position, originalText } = l;
    if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) return BAD;
    if (typeof originalText !== 'string' || originalText === '') return BAD;
    parsed.push({ position, originalText });
  }
  return {
    ok: true,
    value: { recipeId: recipeId.toLowerCase(), lines: parsed, kind: kind as GroceryBuyAs | null },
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
  /** The removed line with its kind, so Undo puts the kind back. */
  removed?: RemovedLine;
}

export function parseRestore(raw: unknown): Parsed<RestoreInput> {
  if (!isObject(raw)) return BAD;
  const { recipeId, text, removed } = raw;
  if (typeof recipeId !== 'string' || !UUID.test(recipeId)) return BAD;
  if (typeof text !== 'string' || text.length > MAX_RESTORE_TEXT) return BAD;
  const value: RestoreInput = { recipeId: recipeId.toLowerCase(), text };
  if (removed !== undefined) {
    if (!isObject(removed)) return BAD;
    const { position, originalText, buyAs } = removed;
    if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) return BAD;
    if (typeof originalText !== 'string' || originalText === '') return BAD;
    if (buyAs !== null && !isBuyAsKind(buyAs)) return BAD;
    value.removed = { position, originalText, buyAs };
  }
  return { ok: true, value };
}

/** The result of a fix, as the actions return it. */
export type FixResult =
  | {
      status: 'ok';
      message: string;
      undoText?: string;
      /** The removed line with its kind, for Undo. */
      removed?: RemovedLine;
      recipeId?: string;
    }
  | { status: 'error'; message: string };

/** The confirm line before a line is removed from its recipe. */
export function removeConfirmText(originalText: string, recipeTitle: string): string {
  return `Remove "${originalText}" from ${recipeTitle}? This changes the recipe.`;
}

/**
 * What "Just this recipe" says after it saved `changed` of `total` lines.
 * Lines are matched by position and text, so a line that changed meanwhile is
 * left alone. Some saved is plain about it. None saved is an error.
 */
export function lineKindResult(changed: number, total: number, clear: boolean): FixResult {
  if (changed === 0) {
    return {
      status: 'error',
      message: 'That line has changed or is gone. Reload the page and try again.',
    };
  }
  const done = clear ? 'Cleared' : 'Saved';
  if (changed < total) {
    return {
      status: 'ok',
      message: `${done} for ${changed} of ${total} lines. The others had changed meanwhile. Reload the page and check them.`,
    };
  }
  return { status: 'ok', message: clear ? 'Cleared for this recipe.' : 'Saved for this recipe.' };
}

/** The kind a group has now: "Now: Whole.", or "Now: no kind yet." */
export function currentKindNote(kind: GroceryBuyAs | null): string {
  return kind === null ? 'Now: no kind yet.' : `Now: ${KIND_LABELS[kind]}.`;
}

/**
 * What a recipe's own override says, for the menu: "Set for this recipe:
 * Pantry." Null when none of its lines has one. When the lines disagree it
 * says so, since one button sets them all alike.
 */
export function ownKindNote(kinds: readonly (GroceryBuyAs | null | undefined)[]): string | null {
  const set = kinds.filter((k): k is GroceryBuyAs => k !== null && k !== undefined);
  if (set.length === 0) return null;
  const first = set[0]!;
  const same = set.length === kinds.length && set.every((k) => k === first);
  return same
    ? `Set for this recipe: ${KIND_LABELS[first]}.`
    : 'Some lines of this recipe have their own kind.';
}
