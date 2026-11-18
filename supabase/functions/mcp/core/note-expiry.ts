// GENERATED from packages/core/src/preferences/note-expiry.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * Expiry dates for temporary notes.
 *
 * A note says "this week" or "next week". The database stores the last day
 * the note applies. This file turns the choice into that date.
 *
 * The rules:
 *
 * - A week ends on a weekday, called `weekEndsOn`. Weekdays use the ISO
 *   numbers 1 (Monday) to 7 (Sunday).
 * - The week ends on the day BEFORE the household's planning day. If no
 *   planning day is set, it ends on Sunday (7). So a household that plans
 *   on Saturday has weeks that run Saturday to Friday.
 * - "This week" is the last day of the current week. If today is that day,
 *   it is today.
 * - "Next week" is seven days after "this week".
 *
 * The code uses plain calendar dates. It does no time zone maths. Pass the
 * household's date, which `localDate` works out from the household's time
 * zone.
 */

/** ISO weekday number: 1 is Monday, 7 is Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Which week a note covers. */
export type NoteExpiryChoice = 'this_week' | 'next_week';

/**
 * A calendar date. Give a `YYYY-MM-DD` string, or a `Date`. A `Date` is read
 * with its local fields, so pass the moment you want as a local date.
 */
export type CalendarDateInput = string | Date;

/** The weekday a week ends on when no planning day is set. */
export const DEFAULT_WEEK_ENDS_ON: IsoWeekday = 7;

const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for the integers 1 to 7. */
export function isIsoWeekday(value: unknown): value is IsoWeekday {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7;
}

/**
 * The weekday a week ends on: the day before the planning day, or Sunday
 * when there is no planning day.
 */
export function weekEndsOnFor(planningDay: number | null | undefined): IsoWeekday {
  if (planningDay === null || planningDay === undefined) {
    return DEFAULT_WEEK_ENDS_ON;
  }
  if (!isIsoWeekday(planningDay)) {
    throw new RangeError(`planning day must be 1 to 7, got ${planningDay}`);
  }
  return planningDay === 1 ? 7 : ((planningDay - 1) as IsoWeekday);
}

/** Days since 1970-01-01 for a calendar date, or a RangeError if it is not real. */
function toDayNumber(year: number, month: number, day: number): number {
  const date = new Date(0);
  // setUTCFullYear avoids Date.UTC treating years 0 to 99 as 1900 to 1999.
  date.setUTCFullYear(year, month - 1, day);
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!real || year < 1 || year > 9999) {
    throw new RangeError(`not a valid calendar date: ${year}-${month}-${day}`);
  }
  return Math.round(date.getTime() / MS_PER_DAY);
}

/** Days since 1970-01-01 for a `YYYY-MM-DD` string or a local `Date`. Throws a RangeError if it is not real. */
export function parseDay(input: CalendarDateInput): number {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new RangeError('not a valid calendar date: invalid Date');
    }
    return toDayNumber(input.getFullYear(), input.getMonth() + 1, input.getDate());
  }
  const match = ISO_DATE.exec(input);
  if (!match) {
    throw new RangeError(`date must look like YYYY-MM-DD, got "${input}"`);
  }
  return toDayNumber(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** `YYYY-MM-DD` for a day number. */
export function formatDay(dayNumber: number): string {
  return new Date(dayNumber * MS_PER_DAY).toISOString().slice(0, 10);
}

/** ISO weekday of a day number. 1970-01-01 was a Thursday (4). */
export function weekdayOf(dayNumber: number): IsoWeekday {
  return (((((dayNumber + 3) % 7) + 7) % 7) + 1) as IsoWeekday;
}

/**
 * The last day a note applies, as `YYYY-MM-DD`.
 *
 * @param choice `this_week` for the last day of the current week, or
 *   `next_week` for the last day of the following week.
 * @param today the caller's local calendar date.
 * @param weekEndsOn the weekday the week ends on, 1 to 7. See `weekEndsOnFor`.
 */
export function noteExpiry(
  choice: NoteExpiryChoice,
  today: CalendarDateInput,
  weekEndsOn: number,
): string {
  if (!isIsoWeekday(weekEndsOn)) {
    throw new RangeError(`week must end on a weekday from 1 to 7, got ${weekEndsOn}`);
  }
  if (choice !== 'this_week' && choice !== 'next_week') {
    throw new RangeError(`unknown note expiry choice: ${String(choice)}`);
  }
  const day = parseDay(today);
  const daysLeft = (weekEndsOn - weekdayOf(day) + 7) % 7;
  return formatDay(day + daysLeft + (choice === 'next_week' ? 7 : 0));
}
