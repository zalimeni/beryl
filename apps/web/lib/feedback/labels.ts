import type { FeedbackKind, FeedbackStatus } from './validate';

/** Plain labels for each status. */
export const FEEDBACK_STATUS_LABELS: Readonly<Record<FeedbackStatus, string>> = {
  new: 'New',
  triaged: 'Triaged',
  dismissed: 'Dismissed',
};

/** Plain labels for each kind. General feedback shows no label. */
export const FEEDBACK_KIND_LABELS: Readonly<Record<FeedbackKind, string | null>> = {
  general: null,
  import_problem: 'Import problem',
  import_fixes: 'Import fixes',
};
