// Check form input for the grocery pages. Pure.

import { cleanGroceryText, SNAPSHOT_LIMITS } from '@beryl/core';

/** Longest device name. The database checks it too. */
export const DEVICE_NAME_MAX = 60;

export type Parsed = { ok: true; value: string } | { ok: false; message: string };

function parseLine(value: FormDataEntryValue | null, max: number, what: string): Parsed {
  if (typeof value !== 'string') return { ok: false, message: `Enter ${what}.` };
  // Check the length before cutting, so long input is refused, not shortened.
  const cleaned = cleanGroceryText(value, Number.MAX_SAFE_INTEGER);
  if (cleaned === '') return { ok: false, message: `Enter ${what}.` };
  if (Array.from(cleaned).length > max) {
    return { ok: false, message: `Keep ${what} to ${max} characters or fewer.` };
  }
  return { ok: true, value: cleaned };
}

/** An item to queue for the Reminders list. */
export function parseQueueTitle(value: FormDataEntryValue | null): Parsed {
  return parseLine(value, SNAPSHOT_LIMITS.title, 'an item');
}

/** A name for a sync device. */
export function parseDeviceName(value: FormDataEntryValue | null): Parsed {
  return parseLine(value, DEVICE_NAME_MAX, 'a device name');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A row id from a hidden field, or null. */
export function parseId(value: FormDataEntryValue | null): string | null {
  return typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null;
}
