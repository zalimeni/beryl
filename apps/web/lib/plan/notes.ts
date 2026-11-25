// Plan entries with a note instead of a recipe (#351). Pure.
//
// A note is the household's own text, such as "Day off" or "Order in pizza".
// It is a main, never a side or dessert. It is text only: render it as text.

import type { PlanSlot } from './options';

/** The text of the Day off button. */
export const DAY_OFF = 'Day off';

/** The longest note, in characters. The database holds the same limit. */
export const NOTE_MAX = 120;

/** The kinds a note can go in. A prep session is a recipe cooked ahead. */
export const NOTE_SLOTS = [
  'weeknight_meal',
  'leftovers',
  'frozen',
] as const satisfies readonly PlanSlot[];

export function canHoldNote(slot: PlanSlot): boolean {
  return (NOTE_SLOTS as readonly PlanSlot[]).includes(slot);
}

export type NoteResult =
  { readonly ok: true; readonly note: string } | { readonly ok: false; readonly message: string };

// Control characters, which a text field cannot send but a forged form can.
const CONTROL = /\p{Cc}/u;

/** Trim and check the text of a note. */
export function cleanNote(raw: string): NoteResult {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, message: 'Write what is planned.' };
  if (Array.from(trimmed).length > NOTE_MAX || CONTROL.test(trimmed)) {
    return { ok: false, message: `Use ${NOTE_MAX} characters or fewer, on one line.` };
  }
  // Runs of spaces become one, so "Order  in pizza" is not a new note.
  return { ok: true, note: trimmed.replace(/\s+/g, ' ') };
}

/** An earlier note, with the day it was planned. */
export interface EarlierNote {
  readonly note: string;
  readonly plannedOn: string;
}

/** Compare notes by this: trimmed, spaces collapsed, case ignored. */
export function noteKey(note: string): string {
  return note.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** How many earlier notes the picker offers. */
export const NOTE_SUGGESTIONS = 20;

/**
 * Earlier notes to suggest while typing: those that contain `typed` (case
 * and spacing ignored), each once, newest first. The first spelling seen
 * for a note, the newest, is the one offered. Day off has its own button.
 */
export function suggestNotes(
  earlier: readonly EarlierNote[],
  typed: string,
  limit = NOTE_SUGGESTIONS,
): string[] {
  const wanted = noteKey(typed);
  const seen = new Set<string>([noteKey(DAY_OFF)]);
  const out: string[] = [];
  for (const { note } of [...earlier].sort((a, b) => b.plannedOn.localeCompare(a.plannedOn))) {
    const key = noteKey(note);
    if (seen.has(key) || !key.includes(wanted)) continue;
    seen.add(key);
    out.push(note);
    if (out.length === limit) break;
  }
  return out;
}

/**
 * The text to save for a cleaned note: the exact text of an earlier note
 * that is the same by `noteKey`, so near-same notes are not stored twice.
 * An exact match wins, then the newest earlier one. Otherwise the note.
 */
export function canonicalNote(note: string, earlier: readonly EarlierNote[]): string {
  const key = noteKey(note);
  const same = earlier.filter((e) => noteKey(e.note) === key);
  if (same.some((e) => e.note === note)) return note;
  const newest = [...same].sort((a, b) => b.plannedOn.localeCompare(a.plannedOn))[0];
  return newest ? newest.note : note;
}

/** True for a plan row that is a note, not a recipe. */
export function isNote(entry: { readonly recipeId: string | null }): boolean {
  return entry.recipeId === null;
}

/** The label beside a note: Not cooking for a weeknight note, else its kind. */
export function noteKindLabel(slot: PlanSlot, slotLabel: string): string {
  return slot === 'weeknight_meal' ? 'Not cooking' : slotLabel;
}
