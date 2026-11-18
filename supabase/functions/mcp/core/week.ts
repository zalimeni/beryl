// GENERATED from packages/core/src/plan/week.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * Weeks for the meal plan.
 *
 * A plan week starts on the household's planning day, the same week the
 * notes use (see `weekEndsOnFor`): it runs from the planning day to the day
 * before it. With no planning day set, it runs Monday to Sunday.
 *
 * The code uses plain calendar dates as `YYYY-MM-DD`. It does no time zone
 * maths. Pass the household's date, from `household_today()` or `localDate`.
 */

import {
  formatDay,
  isIsoWeekday,
  parseDay,
  weekEndsOnFor,
  weekdayOf,
  type IsoWeekday,
} from './note-expiry.ts';

/** One plan week: its seven dates in order, and its neighbours. */
export interface PlanWeek {
  /** The first day of the week. */
  readonly start: string;
  /** The seven dates of the week, from `start`. */
  readonly days: readonly string[];
  /** The first day of the week before. */
  readonly previous: string;
  /** The first day of the week after. */
  readonly next: string;
  /** True when the week holds `today`. */
  readonly holdsToday: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written `YYYY-MM-DD`. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  try {
    parseDay(value);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/**
 * The first and last dates a plan entry may have. The database checks the
 * same range on `plan_entries.planned_on`.
 */
export const PLAN_FIRST_DATE = '2000-01-01';
export const PLAN_LAST_DATE = '2199-12-31';

/** True for a real calendar date inside the plan's range. */
export function isPlanDate(value: unknown): value is string {
  // Same-length ISO dates sort as text in date order.
  return isCalendarDate(value) && value >= PLAN_FIRST_DATE && value <= PLAN_LAST_DATE;
}

/** The weekday a plan week starts on: the planning day, or Monday when none is set. */
export function weekStartsOnFor(planningDay: number | null | undefined): IsoWeekday {
  const endsOn = weekEndsOnFor(planningDay);
  return ((endsOn % 7) + 1) as IsoWeekday;
}

/** The first day of the week that holds `date`, for weeks starting on `startsOn`. */
export function startOfWeek(date: string, startsOn: number): string {
  if (!isIsoWeekday(startsOn)) {
    throw new RangeError(`week must start on a weekday from 1 to 7, got ${startsOn}`);
  }
  const day = parseDay(date);
  return formatDay(day - ((weekdayOf(day) - startsOn + 7) % 7));
}

/** The date `count` days after `date`. A negative count goes back. */
export function addDays(date: string, count: number): string {
  return formatDay(parseDay(date) + count);
}

/**
 * The plan week to show. `requested` is any date in the wanted week, such as
 * a `week` address parameter. When it is missing, not a real date, or
 * outside the plan's range, the week holding `today` is shown.
 */
export function planWeek(requested: unknown, today: string, startsOn: number): PlanWeek {
  const anchor = isPlanDate(requested) ? requested : today;
  const start = startOfWeek(anchor, startsOn);
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  return {
    start,
    days,
    previous: addDays(start, -7),
    next: addDays(start, 7),
    holdsToday: days.includes(today),
  };
}

/** The ISO weekday (1 is Monday) of a `YYYY-MM-DD` date. */
export function weekdayOfDate(date: string): IsoWeekday {
  return weekdayOf(parseDay(date));
}
