// The kinds of attention item, with plain-word labels. Pure.

import type { AttentionKind } from '../supabase/types/attention';

export const ATTENTION_KINDS = [
  'import_failed',
  'capture_incomplete',
  'grocery_unmapped',
  'other',
] as const satisfies readonly AttentionKind[];

// Fails to compile if the database enum gains a kind this list lacks.
type UnlistedKind = Exclude<AttentionKind, (typeof ATTENTION_KINDS)[number]>;
export const ALL_KINDS_LISTED: [UnlistedKind] extends [never] ? true : false = true;

export const KIND_LABELS: Readonly<Record<AttentionKind, string>> = {
  import_failed: 'Import did not finish',
  capture_incomplete: 'Capture is missing something',
  grocery_unmapped: 'Grocery item not matched',
  other: 'Needs a look',
};

export function isAttentionKind(value: unknown): value is AttentionKind {
  return typeof value === 'string' && (ATTENTION_KINDS as readonly string[]).includes(value);
}

/** The label for a kind, with a safe fallback for a value this app does not know yet. */
export function kindLabel(kind: string): string {
  return isAttentionKind(kind) ? KIND_LABELS[kind] : KIND_LABELS.other;
}
