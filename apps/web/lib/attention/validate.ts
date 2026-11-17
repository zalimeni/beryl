// Check an attention item before it is stored. Pure.
//
// Other features call `recordAttentionItem` from an error path, so this
// check is forgiving. It trims and shortens text instead of refusing it, and
// it refuses only what the database would refuse or what cannot be shown.

import { isAttentionKind } from './kinds';
import type { Json } from '../supabase/database.types';
import type { AttentionKind } from './types';

export const SUMMARY_MAX = 300;
/** Longest detail we store, as JSON text. A guard against a pasted page. */
export const DETAIL_MAX_CHARS = 20_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AttentionInput {
  kind: AttentionKind;
  summary: string;
  /** Source details for reference: original text, a link, a batch id. */
  detail?: Readonly<Record<string, unknown>> | null;
  recipeId?: string | null;
}

/** A JSON object, as `JSON.parse` gives it. */
type JsonObject = { [key: string]: Json | undefined };

export interface CleanAttentionItem {
  kind: AttentionKind;
  summary: string;
  detail: JsonObject;
  recipe_id: string | null;
}

export type AttentionValidation =
  | { readonly ok: true; readonly value: CleanAttentionItem }
  | { readonly ok: false; readonly message: string };

/** Collapse whitespace and cut to the limit, ending with an ellipsis when cut. */
export function cleanSummary(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length <= SUMMARY_MAX) return text;
  return `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/** Turn a detail object into JSON-safe data. Returns null when it cannot be stored. */
function toJsonObject(detail: Record<string, unknown>): JsonObject | null {
  let text: string;
  try {
    // JSON.stringify drops undefined values and functions, and throws on
    // cycles and bigint, which is what we want to catch here.
    text = JSON.stringify(detail);
  } catch {
    return null;
  }
  if (text.length > DETAIL_MAX_CHARS) return null;
  return JSON.parse(text) as JsonObject;
}

export function validateAttentionInput(input: AttentionInput): AttentionValidation {
  if (!isAttentionKind(input.kind)) {
    return { ok: false, message: 'Unknown kind of attention item.' };
  }
  if (typeof input.summary !== 'string') {
    return { ok: false, message: 'A summary is required.' };
  }
  const summary = cleanSummary(input.summary);
  if (summary === '') return { ok: false, message: 'A summary is required.' };

  const recipeId = input.recipeId ?? null;
  if (recipeId !== null && !UUID.test(recipeId)) {
    return { ok: false, message: 'The recipe id is not a valid id.' };
  }

  const rawDetail = input.detail ?? {};
  if (!isPlainObject(rawDetail)) {
    return { ok: false, message: 'The detail must be a plain object.' };
  }
  const detail = toJsonObject(rawDetail);
  if (detail === null) {
    return { ok: false, message: 'The detail is too large or cannot be stored as JSON.' };
  }

  return { ok: true, value: { kind: input.kind, summary, detail, recipe_id: recipeId } };
}
