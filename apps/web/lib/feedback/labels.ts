import type { FeedbackStatus } from './validate';

/** Plain labels for each status. */
export const FEEDBACK_STATUS_LABELS: Readonly<Record<FeedbackStatus, string>> = {
  new: 'New',
  triaged: 'Triaged',
  dismissed: 'Dismissed',
};
