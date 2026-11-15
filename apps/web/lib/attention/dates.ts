// Dates on the needs-attention list. Pure.
//
// Dates are shown in the household time zone, so an item added late in the
// evening shows the household's date, not the UTC date. With no zone set, or
// a zone this runtime does not know, they are shown in UTC, as the database
// does in household_today().

const FALLBACK_TIME_ZONE = 'UTC';
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone,
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function zoneFormatter(timeZone: string | null | undefined): Intl.DateTimeFormat {
  if (timeZone) {
    try {
      return formatterFor(timeZone);
    } catch (error) {
      // Intl throws a RangeError for a name it does not know. Use UTC.
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return formatterFor(FALLBACK_TIME_ZONE);
}

/**
 * "Nov 15, 2026" for an ISO timestamp in the given time zone, or an empty
 * string when it is not a date.
 */
export function formatDate(iso: string, timeZone?: string | null): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : zoneFormatter(timeZone).format(date);
}
