// Dates on the needs-attention list. Pure.

const formatter = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  // The server has no household time zone to hand, so the date is the UTC date.
  timeZone: 'UTC',
});

/** "Nov 15, 2026" for an ISO timestamp, or an empty string when it is not a date. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : formatter.format(date);
}
