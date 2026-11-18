// Reads and checks the cooked-log forms. Pure.

import { isPlanDate } from '@beryl/core';
import { isUuid, type Parsed } from '../plan/input';

export type MarkPlannedInput = { readonly entryId: string };
export type LogInput = { readonly cookedOn: string; readonly recipeId: string };
export type CookedTodayInput = { readonly recipeId: string };
export type UndoInput = { readonly cookedId: string };

const BAD_FORM = 'That did not work. Reload the page and try again.';

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function uuidField<K extends string>(
  formData: FormData,
  field: string,
  key: K,
): Parsed<Record<K, string>> {
  const value = text(formData, field);
  if (!isUuid(value)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { [key]: value } as Record<K, string> };
}

/** Mark one planned meal cooked: the plan entry. */
export function parseMarkPlannedInput(formData: FormData): Parsed<MarkPlannedInput> {
  return uuidField(formData, 'entry_id', 'entryId');
}

/** Log an unplanned meal: a day and a recipe. Whether the day is past is checked later. */
export function parseLogInput(formData: FormData): Parsed<LogInput> {
  const cookedOn = text(formData, 'on');
  const recipeId = text(formData, 'recipe_id');
  if (!isPlanDate(cookedOn) || !isUuid(recipeId)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { cookedOn, recipeId } };
}

/** "Cooked today" on a recipe page: the recipe. */
export function parseCookedTodayInput(formData: FormData): Parsed<CookedTodayInput> {
  return uuidField(formData, 'recipe_id', 'recipeId');
}

/** Undo a cooked meal: the cooked-log row. */
export function parseUndoInput(formData: FormData): Parsed<UndoInput> {
  return uuidField(formData, 'cooked_id', 'cookedId');
}
