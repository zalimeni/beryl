// Reads and checks the plan forms. Pure.

import { isPlanDate } from '@beryl/core';
import { isPlanSlot, type PlanSlot } from './options';

export type AddInput = {
  readonly plannedOn: string;
  readonly slot: PlanSlot;
  readonly recipeId: string;
};
export type AddExtraInput = { readonly mealId: string; readonly recipeId: string };
export type SwapInput = { readonly entryId: string; readonly recipeId: string };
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

/** The add form: a day, a meal kind, and a recipe. */
export function parseAddInput(formData: FormData): Parsed<AddInput> {
  const plannedOn = text(formData, 'on');
  const slot = text(formData, 'slot');
  const recipeId = text(formData, 'recipe_id');
  if (!isPlanDate(plannedOn) || !isUuid(recipeId)) return { ok: false, message: BAD_FORM };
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

/** The swap form: the planned meal and its new recipe. */
export function parseSwapInput(formData: FormData): Parsed<SwapInput> {
  const entryId = text(formData, 'swap');
  const recipeId = text(formData, 'recipe_id');
  if (!isUuid(entryId) || !isUuid(recipeId)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { entryId, recipeId } };
}

/** The remove form: the planned meal. */
export function parseRemoveInput(formData: FormData): Parsed<RemoveInput> {
  const entryId = text(formData, 'entry_id');
  if (!isUuid(entryId)) return { ok: false, message: BAD_FORM };
  return { ok: true, value: { entryId } };
}
