// Dates on the plan, for people. Pure.
//
// Plan dates are calendar dates with no time, so they are formatted in UTC,
// which leaves the day as written.

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

const shortFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function asDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** "Monday 16 November" for "2026-11-16". */
export function dayLabel(date: string): string {
  return dayFormat.format(asDate(date)).replace(',', '');
}

/** "16 Nov 2026 to 22 Nov 2026" for a week's first and last dates. */
export function weekRangeLabel(first: string, last: string): string {
  return `${shortFormat.format(asDate(first))} to ${shortFormat.format(asDate(last))}`;
}
