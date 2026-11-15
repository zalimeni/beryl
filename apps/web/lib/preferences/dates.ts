// Calendar-date display helpers for notes. A calendar date is a `YYYY-MM-DD`
// string. There is no time zone maths here: the dates are the ones a person
// reads on a calendar. The household's "today" comes from `localDate` in
// @beryl/core.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a `YYYY-MM-DD` string to milliseconds at UTC midnight, or null if it is not a real date. */
function parseIsoDate(value: unknown): number | null {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time)) return null;
  // Date.parse accepts some impossible dates (2026-02-30 rolls on). Compare to reject them.
  return new Date(time).toISOString().slice(0, 10) === value ? time : null;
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
