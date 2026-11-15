// GENERATED from packages/core/src/groceries/snapshot.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Turn the items a Shortcut sends into clean snapshot entries, one per item.
// Pure. The database diffs the entries against the mirror of the list.
//
// Item text is untrusted: it comes from a phone. Every string is cleaned
// (control, zero-width, and bidirectional characters removed, whitespace
// collapsed, NFC) and capped before it goes anywhere.

import { cleanTextLine } from './html-text.ts';

/** Limits on one snapshot. The database checks them again. */
export const SNAPSHOT_LIMITS = {
  /** Most items in one push. */
  items: 500,
  /** Longest title, after cleaning. Longer titles are cut. */
  title: 200,
  /** Longest notes, after cleaning. Longer notes are cut. */
  notes: 500,
  /** Longest Reminders identifier. A longer one is ignored. */
  id: 200,
} as const;

/** One cleaned item, ready for the database. One entry per item key. */
export interface SnapshotEntry {
  /** "id:" plus the Reminders identifier, or "t:" plus the normalised title. */
  key: string;
  /** Title to show. */
  title: string;
  /** Normalised title. */
  norm: string;
  notes: string | null;
  /** True when the item is completed. False when any copy of it is open. */
  completed: boolean;
  /** Latest completion date sent for this key, as ISO 8601 UTC, or null. */
  completed_at: string | null;
}

export interface PreparedSnapshot {
  entries: SnapshotEntry[];
  /** Items left out because they had no usable title. */
  skipped: number;
}

/** Cut a string to at most `max` code points. */
function cut(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('').trimEnd();
}

/** Clean untrusted text for one line, and cap it. */
export function cleanGroceryText(text: string, max: number): string {
  return cut(cleanTextLine(text), max);
}

/**
 * The form of a title used to match items across snapshots: cleaned,
 * whitespace collapsed, lowercase. So "  Whole  Milk" and "whole milk" are
 * the same item.
 */
export function normalizeGroceryTitle(title: string): string {
  return cleanGroceryText(title, SNAPSHOT_LIMITS.title).toLowerCase().normalize('NFC');
}

/** Read a completion flag the way a Shortcut may send it. Null when unknown. */
export function parseCompleted(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 0) return value === 1;
  if (typeof value !== 'string') return null;
  const word = value.trim().toLowerCase();
  if (['true', 'yes', '1'].includes(word)) return true;
  if (['false', 'no', '0', ''].includes(word)) return false;
  return null;
}

// ISO 8601 with a date, a time, and an offset or Z. Shortcuts gives this
// when the date is formatted as "ISO 8601".
const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/i;

const EARLIEST = Date.UTC(2000, 0, 1);
const LEEWAY_MS = 24 * 60 * 60 * 1000;

/**
 * Read a completion date. Only ISO 8601 with a time zone is accepted,
 * because a local date format cannot be read safely. A date before 2000 or
 * more than a day after `now` is ignored. Null when unusable.
 */
export function parseCompletionDate(value: unknown, now: Date): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!ISO_DATE_TIME.test(text)) return null;
  const ms = Date.parse(text.replace(' ', 'T'));
  if (Number.isNaN(ms) || ms < EARLIEST || ms > now.getTime() + LEEWAY_MS) return null;
  return new Date(ms).toISOString();
}

interface RawItem {
  title: string;
  id: string | null;
  notes: string | null;
  completed: boolean;
  completedAt: string | null;
}

/** Read one item. A bare string is an open item with that title. */
function readItem(raw: unknown, now: Date): RawItem | null {
  if (typeof raw === 'string') raw = { title: raw };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.title !== 'string') return null;
  const title = cleanGroceryText(item.title, SNAPSHOT_LIMITS.title);
  if (title === '') return null;

  const rawId = typeof item.id === 'string' ? cleanTextLine(item.id) : '';
  const id = rawId !== '' && rawId.length <= SNAPSHOT_LIMITS.id ? rawId : null;
  const notesText =
    typeof item.notes === 'string' ? cleanGroceryText(item.notes, SNAPSHOT_LIMITS.notes) : '';
  const completedAt = parseCompletionDate(item.completedAt, now);
  // With no usable flag, a completion date means the item is completed.
  const completed = parseCompleted(item.completed) ?? completedAt !== null;

  return {
    title,
    id,
    notes: notesText === '' ? null : notesText,
    completed,
    completedAt: completed ? completedAt : null,
  };
}

function laterOf(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return a >= b ? a : b;
}

/**
 * Clean a list of raw items and merge copies that share a key. A merged item
 * is open when any copy is open, so "milk" bought and then added again
 * stays on the list. Its completion date is the latest of its copies, so
 * the purchase is still recorded. The first open copy gives the title and
 * notes.
 */
export function prepareSnapshot(rawItems: readonly unknown[], now: Date): PreparedSnapshot {
  const byKey = new Map<string, SnapshotEntry>();
  let skipped = 0;

  for (const raw of rawItems) {
    const item = readItem(raw, now);
    if (item === null) {
      skipped += 1;
      continue;
    }
    const norm = normalizeGroceryTitle(item.title);
    const key = item.id !== null ? `id:${item.id}` : `t:${norm}`;
    const entry: SnapshotEntry = {
      key,
      title: item.title,
      norm,
      notes: item.notes,
      completed: item.completed,
      completed_at: item.completedAt,
    };
    const seen = byKey.get(key);
    if (seen === undefined) {
      byKey.set(key, entry);
      continue;
    }
    const keepNew = seen.completed && !entry.completed;
    byKey.set(key, {
      ...(keepNew ? entry : seen),
      completed: seen.completed && entry.completed,
      completed_at: laterOf(seen.completed_at, entry.completed_at),
    });
  }

  return { entries: [...byKey.values()], skipped };
}
