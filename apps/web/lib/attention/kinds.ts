// The kinds of attention item, with plain-word labels. Pure.

import { PARTIAL_DETAIL_REASON } from '../recipes/import/attention';
import type { AttentionKind } from './types';

export const ATTENTION_KINDS = [
  'import_failed',
  'recipe_incomplete',
  'grocery_unmapped',
  'other',
  'import_again',
] as const satisfies readonly AttentionKind[];

// Fails to compile if the database enum gains a kind this list lacks.
type UnlistedKind = Exclude<AttentionKind, (typeof ATTENTION_KINDS)[number]>;
export const ALL_KINDS_LISTED: [UnlistedKind] extends [never] ? true : false = true;

export const KIND_LABELS: Readonly<Record<AttentionKind, string>> = {
  import_failed: 'Import did not finish',
  recipe_incomplete: 'Recipe is missing something',
  grocery_unmapped: 'Grocery item not matched',
  other: 'Needs a look',
  import_again: 'Imported again; replace?',
};

export function isAttentionKind(value: unknown): value is AttentionKind {
  return typeof value === 'string' && (ATTENTION_KINDS as readonly string[]).includes(value);
}

/** The label for a kind, with a safe fallback for a value this app does not know yet. */
export function kindLabel(kind: string): string {
  return isAttentionKind(kind) ? KIND_LABELS[kind] : KIND_LABELS.other;
}

/** The label for a recipe saved from a preview-only page. */
export const PREVIEW_ONLY_LABEL = 'Recipe may be incomplete (preview only)';

/**
 * The label for an item. A recipe_incomplete item whose `detail.reason` is
 * `preview-only` gets its own label. Every other item gets its kind's label.
 */
export function itemLabel(kind: string, detail: unknown): string {
  if (kind === 'recipe_incomplete' && isRecord(detail) && detail.reason === PARTIAL_DETAIL_REASON) {
    return PREVIEW_ONLY_LABEL;
  }
  return kindLabel(kind);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
