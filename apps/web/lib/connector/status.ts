import { formatSince } from '../groceries/format';

// How long ago the person last used their Claude connector. Pure.
//
// The connector function records the time of the person's last request
// (`connector_usage`). Claude holds the token, not Beryl, so use is the only
// signal Beryl has. Any recorded use counts as connected, whatever its age.
// With no record, Beryl makes no claim either way.

/**
 * "2 days ago" for a recorded use of any age, or null when there is no usable
 * record. `lastUsedAt` is an ISO time from `connector_status()`, or null.
 */
export function connectorLastUsed(lastUsedAt: string | null, now: Date): string | null {
  if (lastUsedAt === null) return null;
  return formatSince(lastUsedAt, now);
}
