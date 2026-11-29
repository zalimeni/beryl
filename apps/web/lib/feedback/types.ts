import type { FeedbackStatus } from './validate';

/** How many rows one page of the triage list holds. */
export const FEEDBACK_PAGE_SIZE = 50;

export interface FeedbackItem {
  id: string;
  created_by: string | null;
  created_at: string;
  page_path: string;
  body: string;
  app_version: string | null;
  status: FeedbackStatus;
  issue_number: number | null;
}

export interface FeedbackList {
  items: FeedbackItem[];
  /** True when there are more rows than one page shows. */
  more: boolean;
  /** Names of the senders, by user id. Only an admin can read other members. */
  senders: ReadonlyMap<string, string>;
}
