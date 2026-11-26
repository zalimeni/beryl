import { formatLineTitle } from '@beryl/core';
import type { GroceryLineStatus } from './types';

// How long ago something happened, in plain words. Pure.
//
// Relative times need no time zone, so the server can draw them for every
// viewer the same way.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

/**
 * "just now", "5 minutes ago", "3 hours ago", "2 days ago". Null for a
 * missing or unreadable time. A time in the future reads as "just now".
 */
export function formatSince(iso: string | null, now: Date): string | null {
  if (iso === null) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const elapsed = now.getTime() - then;
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return plural(Math.floor(elapsed / MINUTE), 'minute');
  if (elapsed < DAY) return plural(Math.floor(elapsed / HOUR), 'hour');
  return plural(Math.floor(elapsed / DAY), 'day');
}

/** What the page shows for one Beryl line. */
export interface LineDisplay {
  /** "Onions · 3", or "Milk" when the line has no amount. */
  text: string;
  /** A short, plain state label. */
  label: string;
}

const STATE_LABELS: Record<GroceryLineStatus, string> = {
  pending: 'Waiting for the phone',
  claimed: 'Waiting for the phone',
  on_list: 'On the list',
  bought: 'Bought',
};

/** The display text and state label of a line. Pure. */
export function formatLine(line: {
  title: string;
  amount_text: string | null;
  status: GroceryLineStatus;
}): LineDisplay {
  const amount = line.amount_text?.trim() ?? '';
  return {
    text: formatLineTitle(line.title, amount === '' ? null : amount),
    label: STATE_LABELS[line.status],
  };
}
