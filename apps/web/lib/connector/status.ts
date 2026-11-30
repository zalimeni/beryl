import { formatSince } from '../groceries/format';

// Whether the person's Claude connector counts as connected. Pure.
//
// The connector function records the time of the person's last request
// (`connector_usage`). Claude holds the token, not Beryl, so use is the only
// signal Beryl has: a person who has not used the connector in a month is
// shown as not connected, and one request puts them back.

/** Days since the last use after which the connector no longer counts as connected. */
export const CONNECTED_WITHIN_DAYS = 30;

const DAY_MS = 24 * 60 * 60_000;

export interface ConnectorStatus {
  readonly connected: boolean;
  /** "2 days ago", or null when the connector was never used. */
  readonly lastUsed: string | null;
}

/** `lastUsedAt` is an ISO time from `connector_status()`, or null for never. */
export function connectorStatus(lastUsedAt: string | null, now: Date): ConnectorStatus {
  const lastUsed = formatSince(lastUsedAt, now);
  if (lastUsedAt === null || lastUsed === null) return { connected: false, lastUsed: null };
  const age = now.getTime() - Date.parse(lastUsedAt);
  return { connected: age <= CONNECTED_WITHIN_DAYS * DAY_MS, lastUsed };
}
