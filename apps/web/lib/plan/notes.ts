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
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Trim and check the text of a note. */
export function cleanNote(raw: string): NoteResult {
  const note = raw.trim();
  if (note === '') return { ok: false, message: 'Write what is planned.' };
  if (Array.from(note).length > NOTE_MAX || CONTROL.test(note)) {
    return { ok: false, message: `Use ${NOTE_MAX} characters or fewer, on one line.` };
  }
  return { ok: true, note };
}

/** True for a plan row that is a note, not a recipe. */
export function isNote(entry: { readonly recipeId: string | null }): boolean {
  return entry.recipeId === null;
}

/** The label beside a note: Not cooking for a weeknight note, else its kind. */
export function noteKindLabel(slot: PlanSlot, slotLabel: string): string {
  return slot === 'weeknight_meal' ? 'Not cooking' : slotLabel;
}
