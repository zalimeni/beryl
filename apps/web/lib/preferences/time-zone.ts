import type { SupabaseClient } from '@supabase/supabase-js';
import { canonicalTimeZone, isSupportedTimeZone } from '@beryl/core';
import type { MemberRole } from '../auth/access';
import type { Database } from '../supabase/database.types';

// Filling the household time zone from a browser. The rule, in one place:
//
//   - the name must be one the server knows (the IANA list);
//   - an admin or an editor may fill it, and only while it is empty and no
//     person has chosen a value (or cleared it on purpose);
//   - a value that is set is never changed here.
//
// The database stays the last line: the update below matches only an empty
// row, so two browsers racing cannot overwrite each other.

/** Where an automatically filled zone came from. See docs/preferences.md. */
export const TIME_ZONE_SOURCES = ['browser', 'household'] as const;
export type TimeZoneSource = (typeof TIME_ZONE_SOURCES)[number];

const MAX_ZONE_LENGTH = 64;

/**
 * The name to store for a time zone a browser reported, or null if the
 * server does not accept it. It takes the canonical name (so an alias such as
 * "Asia/Kolkata" is stored as "Asia/Calcutta") and then requires it to be in
 * the `Intl.supportedValuesOf('timeZone')` list, plus "UTC".
 */
export function validBrowserTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_ZONE_LENGTH) return null;
  const zone = canonicalTimeZone(value);
  return zone !== null && isSupportedTimeZone(zone) ? zone : null;
}

/** True only while the zone is empty and nobody has chosen a value or cleared it. */
export function mayFillTimeZone(current: {
  timezone: string | null;
  timezone_source: string | null;
}): boolean {
  return current.timezone === null && current.timezone_source === null;
}

/** Roles that may fill an empty zone. Both can already edit the settings row. */
export function roleMayFillTimeZone(role: MemberRole | null | undefined): boolean {
  return role === 'admin' || role === 'editor';
}

export type FillTimeZoneResult = 'filled' | 'not-empty' | 'invalid' | 'forbidden' | 'failed';

/**
 * Fill the household time zone from a browser, once. Never overwrites. The
 * `role` comes from the verified viewer, not from the request.
 */
export async function fillEmptyTimeZone(
  supabase: SupabaseClient<Database>,
  role: MemberRole | null | undefined,
  reported: unknown,
): Promise<FillTimeZoneResult> {
  if (!roleMayFillTimeZone(role)) return 'forbidden';
  const zone = validBrowserTimeZone(reported);
  if (zone === null) return 'invalid';

  const { data, error } = await supabase
    .from('household_settings')
    .update({ timezone: zone, timezone_source: 'browser' })
    .eq('id', true)
    .is('timezone', null)
    .is('timezone_source', null)
    .select('id');
  if (error) {
    console.error('fill household time zone failed', { code: error.code });
    return 'failed';
  }
  return data.length === 1 ? 'filled' : 'not-empty';
}

/**
 * The source to store when a person saves the Household form. A zone that did
 * not change keeps its source. A changed zone, and an empty zone, are the
 * household's own choice.
 */
export function sourceAfterSave(
  current: { timezone: string | null; timezone_source: string | null },
  submitted: string | null,
): TimeZoneSource | null {
  // An empty zone in the form is the household's choice of UTC, so it is never refilled.
  if (submitted === null) return 'household';
  if (submitted === current.timezone) {
    return current.timezone_source === 'browser' || current.timezone_source === 'household'
      ? current.timezone_source
      : null;
  }
  return 'household';
}
