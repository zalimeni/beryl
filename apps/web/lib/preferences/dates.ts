// Calendar-date helpers for notes. A calendar date is a `YYYY-MM-DD` string.
// There is no time zone maths here: the dates are the ones a person reads
// on a calendar.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Parse a `YYYY-MM-DD` string to milliseconds at UTC midnight, or null if it is not a real date. */
function parseIsoDate(value: unknown): number | null {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time)) return null;
  // Date.parse accepts some impossible dates (2026-02-30 rolls on). Compare to reject them.
  return new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

/** The server clock's calendar date in UTC, as `YYYY-MM-DD`. */
export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Pick the calendar date to count a note from.
 *
 * The browser sends the person's local date, because the server does not know
 * their time zone. Time zones differ from UTC by less than a day in either
 * direction, so a sent date within one day of the server's UTC date is
 * plausible. Anything else is ignored and the UTC date is used.
 */
export function resolveToday(sent: unknown, now: Date): string {
  const fallback = utcDate(now);
  const sentTime = parseIsoDate(sent);
  const serverTime = parseIsoDate(fallback);
  if (sentTime === null || serverTime === null) return fallback;
  return Math.abs(sentTime - serverTime) <= MS_PER_DAY ? (sent as string) : fallback;
}

/** Show a `YYYY-MM-DD` date as, for example, "Sun, Nov 22, 2026". Returns the input if it is not a date. */
export function formatDate(value: string): string {
  if (parseIsoDate(value) === null) return value;
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
