/**
 * The household's local calendar date.
 *
 * The household sets an IANA time zone name, in the form "Area/City". An empty
 * or unusable zone means UTC. The database does the same in
 * `household_today()`, so the server and the database agree on "today".
 *
 * Two checks exist, and they differ on purpose. `isSupportedTimeZone` is the
 * strict list the settings form offers. `localDate` accepts any name `Intl`
 * understands, including aliases the list leaves out (the list holds the
 * canonical name only, such as "Asia/Calcutta" for "Asia/Kolkata"). The
 * database accepts those aliases, so `localDate` must not ignore them.
 * `canonicalTimeZone` turns a typed name, alias or not, into the canonical
 * name that the form stores.
 *
 * This is the only place that does time zone maths. It uses `Intl`, so it
 * needs no library and follows daylight saving.
 */

/** The zone used when the household has not set one. */
export const FALLBACK_TIME_ZONE = 'UTC';

let knownZones: ReadonlySet<string> | undefined;

/**
 * Every time zone name the runtime supports, sorted. `Intl` lists canonical
 * names only and leaves out "UTC", so "UTC" is added.
 */
export function supportedTimeZones(): readonly string[] {
  return [...zoneSet()].sort();
}

function zoneSet(): ReadonlySet<string> {
  knownZones ??= new Set([...Intl.supportedValuesOf('timeZone'), FALLBACK_TIME_ZONE]);
  return knownZones;
}

/** True when `value` is exactly a name in `supportedTimeZones()`. Used to check the form. */
export function isSupportedTimeZone(value: unknown): value is string {
  return typeof value === 'string' && zoneSet().has(value);
}

/**
 * The canonical name for a time zone the household typed, or null when the
 * runtime does not know it. It ignores case and accepts aliases, so
 * "asia/kolkata" gives "Asia/Calcutta" and "US/Pacific" gives
 * "America/Los_Angeles". `Intl` does the work, so there is no alias table to
 * keep. A fixed UTC offset such as "+05:00" is not a zone name and gives null.
 */
export function canonicalTimeZone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  if (name === '' || /^[+-]/.test(name)) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: name }).resolvedOptions().timeZone;
  } catch (error) {
    // Intl throws a RangeError for a name it does not know.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/**
 * The calendar date at `now` in `timeZone`, as `YYYY-MM-DD`. A null, empty,
 * or unknown zone gives the UTC date. It never throws for a bad zone. It
 * throws a RangeError for an invalid `Date`, which is a bug in the caller.
 */
export function localDate(now: Date, timeZone: string | null | undefined): string {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError('not a valid time: invalid Date');
  }
  if (timeZone) {
    try {
      return formatDate(now, timeZone);
    } catch (error) {
      // Intl throws a RangeError for a name it does not know. Use UTC.
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return formatDate(now, FALLBACK_TIME_ZONE);
}

function formatDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: 'year' | 'month' | 'day') =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}
