// The weekly stock check (#376). Pure.
//
// The review asks "Have it" or "Need it" about pantry items, and about any
// item the household said it has. An answer is kept for a number of days
// (the household setting stock_check_days). Within that time the review
// pre-selects it and says when it was given. After that it asks again with
// nothing selected.
//
// Days are calendar days in the household's time zone, so an answer given
// at 23:50 is one day old at 00:10. With an interval of N, an answer given
// on day D is kept through day D + N - 1 and asked again on day D + N.

import { localDate } from '../preferences/local-date';

/** The household setting's default, as in the migration. */
export const DEFAULT_STOCK_CHECK_DAYS = 7;
export const STOCK_CHECK_DAYS_MIN = 1;
export const STOCK_CHECK_DAYS_MAX = 90;

/** The newest stock answer for an ingredient. */
export interface StockCheck {
  have: boolean;
  /** When it was given: a Date, or the ISO timestamp the database returns. */
  checkedAt: Date | string;
}

export type StockState =
  /** Never answered, or the answer is old enough to ask again. Nothing is selected. */
  | { status: 'ask' }
  /** Answered within the interval. Pre-select it and say how long ago. */
  | { status: 'answered'; have: boolean; daysAgo: number };

/** A whole number from 1 to 90, else the default. Guards a bad setting. */
export function stockCheckInterval(days: number | null | undefined): number {
  return typeof days === 'number' &&
    Number.isInteger(days) &&
    days >= STOCK_CHECK_DAYS_MIN &&
    days <= STOCK_CHECK_DAYS_MAX
    ? days
    : DEFAULT_STOCK_CHECK_DAYS;
}

/** Whole calendar days from one `YYYY-MM-DD` date to another. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Whether to ask again. `check` is the newest answer or null. A bad
 * timestamp counts as no answer. A time in the future (a clock that ran
 * ahead) counts as today.
 */
export function stockState(
  check: StockCheck | null | undefined,
  now: Date,
  intervalDays: number | null | undefined,
  timeZone: string | null | undefined,
): StockState {
  if (!check) return { status: 'ask' };
  const at = check.checkedAt instanceof Date ? check.checkedAt : new Date(check.checkedAt);
  if (Number.isNaN(at.getTime())) return { status: 'ask' };
  const daysAgo = Math.max(0, daysBetween(localDate(at, timeZone), localDate(now, timeZone)));
  if (daysAgo >= stockCheckInterval(intervalDays)) return { status: 'ask' };
  return { status: 'answered', have: check.have, daysAgo };
}

/** "checked today", "checked yesterday", or "checked 3 days ago". */
export function checkedAgo(daysAgo: number): string {
  if (daysAgo <= 0) return 'checked today';
  if (daysAgo === 1) return 'checked yesterday';
  return `checked ${daysAgo} days ago`;
}

/**
 * Whether a review group shows the Have it / Need it pair: every pantry
 * item, and any other item whose newest answer is "Have it".
 */
export function asksStock(
  buyAs: 'pantry' | 'whole' | 'measured' | null,
  check: StockCheck | null | undefined,
): boolean {
  return buyAs === 'pantry' || check?.have === true;
}
