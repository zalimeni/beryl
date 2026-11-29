// Check feedback form input. Pure. The database checks the same limits.

import type { Database } from '../supabase/database.types';

export type FeedbackStatus = Database['public']['Enums']['feedback_status'];

/** Every status, in the order the filter shows them. Must match the database enum. */
export const FEEDBACK_STATUSES = [
  'new',
  'triaged',
  'dismissed',
] as const satisfies readonly FeedbackStatus[];

// Fails to compile if the database enum gains a status this list lacks.
type UnlistedStatus = Exclude<FeedbackStatus, (typeof FEEDBACK_STATUSES)[number]>;
export const ALL_STATUSES_LISTED: [UnlistedStatus] extends [never] ? true : false = true;

export const FEEDBACK_MAX = 4000;
export const PAGE_PATH_MAX = 200;
export const APP_VERSION_MAX = 64;
/** The largest value of a Postgres `integer`. */
export const ISSUE_NUMBER_MAX = 2_147_483_647;

export type ParsedText = { ok: true; value: string } | { ok: false; message: string };

// Control characters other than tab and newline. They have no place in text.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/**
 * The feedback text. Line breaks are kept. It is refused, not cut short, when
 * it is empty or too long, so a person never loses the end of a note.
 */
export function parseFeedbackBody(value: FormDataEntryValue | null): ParsedText {
  if (typeof value !== 'string') return { ok: false, message: 'Write something to send.' };
  const cleaned = value.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();
  if (cleaned === '') return { ok: false, message: 'Write something to send.' };
  if (Array.from(cleaned).length > FEEDBACK_MAX) {
    return {
      ok: false,
      message: `Keep it to ${FEEDBACK_MAX} characters or fewer. Send the rest as a second note.`,
    };
  }
  return { ok: true, value: cleaned };
}

/**
 * The path of the page the person was on. It comes from the browser, so it is
 * only trusted as text: anything that is not a plain path becomes "/", and a
 * long one is cut to the limit.
 */
export function parsePagePath(value: FormDataEntryValue | null): string {
  if (typeof value !== 'string') return '/';
  const cleaned = value.replace(CONTROL, '').replace(/\s/g, '');
  if (!cleaned.startsWith('/') || cleaned.startsWith('//')) return '/';
  return Array.from(cleaned).slice(0, PAGE_PATH_MAX).join('');
}

/** The app version, or null when it is missing or too long to be one. */
export function parseAppVersion(value: FormDataEntryValue | null): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(CONTROL, '').trim();
  if (cleaned === '' || Array.from(cleaned).length > APP_VERSION_MAX) return null;
  return cleaned;
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return typeof value === 'string' && (FEEDBACK_STATUSES as readonly string[]).includes(value);
}

/** The status filter from the address: a status, or null for all of them. */
export function parseStatusFilter(value: string | string[] | undefined): FeedbackStatus | null {
  return typeof value === 'string' && isFeedbackStatus(value) ? value : null;
}

export type ParsedIssue = { ok: true; value: number | null } | { ok: false; message: string };

/** An issue number from a field. Empty means none. */
export function parseIssueNumber(value: FormDataEntryValue | null): ParsedIssue {
  if (typeof value !== 'string') return { ok: false, message: 'Enter an issue number.' };
  const text = value.trim().replace(/^#/, '');
  if (text === '') return { ok: true, value: null };
  if (!/^\d{1,10}$/.test(text)) return { ok: false, message: 'Enter an issue number, such as 42.' };
  const number = Number(text);
  if (number < 1 || number > ISSUE_NUMBER_MAX) {
    return { ok: false, message: 'Enter an issue number, such as 42.' };
  }
  return { ok: true, value: number };
}
