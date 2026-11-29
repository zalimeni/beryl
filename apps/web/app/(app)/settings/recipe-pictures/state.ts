import type { BackfillSummary } from '../../../../lib/recipes/images/backfill';

export type BackfillState =
  | { readonly status: 'idle'; readonly message: ''; readonly summary: null }
  | { readonly status: 'error'; readonly message: string; readonly summary: null }
  | { readonly status: 'done'; readonly message: ''; readonly summary: BackfillSummary };

export const idleBackfill: BackfillState = { status: 'idle', message: '', summary: null };
