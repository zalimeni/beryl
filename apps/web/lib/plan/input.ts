// Reads and checks the plan forms. Pure.

import { BATCHES, isPlanDate } from '@beryl/core';
import { DAY_OFF, canHoldNote, cleanNote } from './notes';
import { isPlanSlot, type PlanSlot } from './options';

/** A recipe on a day, or a note (Day off, Order in pizza) with no recipe. */
export type AddInput =
  | {
      readonly plannedOn: string;
      readonly slot: PlanSlot;
      readonly recipeId: string;
      readonly note?: undefined;
    }
  | {
      readonly plannedOn: string;
      readonly slot: PlanSlot;
      readonly note: string;
      readonly recipeId?: undefined;
    };
export type AddExtraInput = { readonly mealId: string; readonly recipeId: string };
export type SwapInput = {
  readonly entryId: string;
  readonly recipeId: string;
  /** True when the person saw the leftovers step (#448) before choosing. */
  readonly leftoversStep: boolean;
  /** The Keep leftovers tick. Only meaningful when `leftoversStep` is true. */
  readonly keepLeftovers: boolean;
  /** The leftovers entries the step showed. Compared with the server's, never used for a write. */
  readonly shownLeftovers: readonly string[];
  /** The batch chosen in the step, or undefined to work it out from servings. */
  readonly batch?: number;
};
export type BatchInput = { readonly entryId: string; readonly batch: number };
export type RemoveInput = { readonly entryId: string };

export type Parsed<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed UUID, so a bad id never reaches a query. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

const BAD_FORM = 'That did not work. Reload the page and try again.';

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/**
 * The add form: a day, a meal kind, and either a recipe (`recipe_id`) or a
 * note (`note`). Exactly one of the two. A note is trimmed and checked here.
 */
export function parseAddInput(formData: FormData): Parsed<AddInput> {
  const plannedOn = text(formData, 'on');
  const slot = text(formData, 'slot');
  const recipeId = text(formData, 'recipe_id');
  if (!isPlanDate(plannedOn)) return { ok: false, message: BAD_FORM };
  // The Day off button sends `day_off`; the text field sends `note`.
  const dayOff = formData.has('day_off');
  if (dayOff || formData.has('note')) {
    // A recipe and a note together is a forged or broken form.
    if (formData.has('recipe_id')) return { ok: false, message: BAD_FORM };
    if (!isPlanSlot(slot)) return { ok: false, message: 'Choose what kind of meal it is.' };
    if (!canHoldNote(slot)) return { ok: false, message: 'A prep session needs a recipe.' };
    // Day off is a weeknight entry only.
    if (dayOff && slot !== 'weeknight_meal') return { ok: false, message: BAD_FORM };
    const note = cleanNote(dayOff ? DAY_OFF : text(formData, 'note'));
    return note.ok ? { ok: true, value: { plannedOn, slot, note: note.note } } : note;
  }
  if (!isUuid(recipeId)) return { ok: false, message: BAD_FORM };
  if (!isPlanSlot(slot)) return { ok: false, message: 'Choose what kind of meal it is.' };
  return { ok: true, value: { plannedOn, slot, recipeId } };
}

/** The add-an-extra form: the meal (its main's plan entry) and a recipe. */
export function parseAddExtraInput(formData: FormData): Parsed<AddExtraInput> {
  const mealId = text(formData, 'meal');
  const recipeId = text(formData, 'recipe_id');
  if (!isUuid(mealId) || !isUuid(recipeId)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { mealId, recipeId } };
}

/**
 * The swap form: the planned meal and its new recipe. The leftovers step
 * (#448) adds `leftovers_step`, `keep_leftovers` (a ticked checkbox), and the
 * chosen `batch`.
 */
export function parseSwapInput(formData: FormData): Parsed<SwapInput> {
  const entryId = text(formData, 'swap');
  const recipeId = text(formData, 'recipe_id');
  if (!isUuid(entryId) || !isUuid(recipeId)) return { ok: false, message: BAD_FORM };
  const leftoversStep = formData.has('leftovers_step');
  const keepLeftovers = leftoversStep && formData.has('keep_leftovers');
  const shownLeftovers = formData
    .getAll('leftover_id')
    .filter((v): v is string => typeof v === 'string');
  if (
    !shownLeftovers.every(isUuid) ||
    shownLeftovers.length !== formData.getAll('leftover_id').length
  ) {
    return { ok: false, message: BAD_FORM };
  }
  const base = { entryId, recipeId, leftoversStep, keepLeftovers, shownLeftovers };
  if (!formData.has('batch')) return { ok: true, value: base };
  const batch = Number(text(formData, 'batch'));
  if (!BATCHES.includes(batch)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { ...base, batch } };
}

/** The remove form: the planned meal. */
export function parseRemoveInput(formData: FormData): Parsed<RemoveInput> {
  const entryId = text(formData, 'entry_id');
  if (!isUuid(entryId)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { entryId } };
}

/** The leftovers form (#372): the cooked meal and the day to plan its leftovers on. */
export function parseLeftoversInput(
  formData: FormData,
): Parsed<{ readonly entryId: string; readonly on: string }> {
  const entryId = text(formData, 'entry_id');
  const on = text(formData, 'on');
  if (!isUuid(entryId) || !isPlanDate(on)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { entryId, on } };
}

/** The batch form: the planned meal and one of the five batch sizes. */
export function parseBatchInput(formData: FormData): Parsed<BatchInput> {
  const entryId = text(formData, 'entry_id');
  const batch = Number(text(formData, 'batch'));
  if (!isUuid(entryId) || !BATCHES.includes(batch)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { entryId, batch } };
}
