// Public entry for other features. Import from here:
//
//   import { recordAttentionItem, getAttentionSummary } from '../lib/attention';
//
// Both are server-only. See docs/needs-attention.md.

export { getAttentionSummary } from './summary';
export {
  addCaptionToOpenFailure,
  hasOpenImportFailure,
  recordAttentionItem,
  type RecordResult,
} from './record';
export type { AttentionInput } from './validate';
export type { AttentionSummary } from './plural';
export { ATTENTION_KINDS, itemLabel, kindLabel } from './kinds';
export type { AttentionKind } from './types';
