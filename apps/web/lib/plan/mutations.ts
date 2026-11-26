import 'server-only';
import { createClient } from '../supabase/server';
import type { AddExtraInput, AddInput, BatchInput, SwapInput } from './input';
import { addExtraRefusal, canHaveBatch, removeRefusal } from './meals';
import { canonicalNote } from './notes';
import { loadEarlierNotes } from './notes-history';
import { getPlanEntry } from './queries';

export type MutationResult =
  | { readonly ok: true; readonly plannedOn: string }
  | { readonly ok: false; readonly message: string };

/** Postgres error codes the plan reacts to. */
const PG_UNIQUE_VIOLATION = '23505';
const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_INSUFFICIENT_PRIVILEGE = '42501';
const PG_CHECK_VIOLATION = '23514';

/** A short message for a failed plan write. Unexpected errors are logged by code only. */
export function describePlanError(error: { code?: string }, action: string): string {
  switch (error.code) {
    case PG_UNIQUE_VIOLATION:
      return 'That is already planned for that meal on that day.';
    case PG_FOREIGN_KEY_VIOLATION:
      return 'That recipe or meal was not found. It may have been deleted.';
    case PG_CHECK_VIOLATION:
      return 'That change is not allowed for that entry.';
    case PG_INSUFFICIENT_PRIVILEGE:
      return 'You do not have permission to do that.';
    default:
      console.error(`${action} failed`, { code: error.code });
      return 'Something went wrong. Try again.';
  }
}

const GONE = 'That meal is no longer on the plan. Reload the page to see the latest.';

/** Put a recipe, or a note with no recipe, on a day. */
export async function addPlanEntry(input: AddInput): Promise<MutationResult> {
  const supabase = await createClient();
  // A note that matches an earlier one is saved as that earlier text.
  const { error } =
    input.note === undefined
      ? await supabase
          .from('plan_entries')
          .insert({ planned_on: input.plannedOn, slot: input.slot, recipe_id: input.recipeId })
      : await supabase.from('plan_entries').insert({
          planned_on: input.plannedOn,
          slot: input.slot,
          note: canonicalNote(input.note, await loadEarlierNotes()),
        });
  if (error) return { ok: false, message: describePlanError(error, 'add plan entry') };
  return { ok: true, plannedOn: input.plannedOn };
}

/**
 * Add a side or dessert to a meal. The extra takes its day and slot from the
 * main. The database refuses an extra on an extra, or on another day.
 */
export async function addExtraEntry(input: AddExtraInput): Promise<MutationResult> {
  const main = await getPlanEntry(input.mealId);
  const refusal = addExtraRefusal(main);
  if (refusal !== null || main === null) {
    return { ok: false, message: refusal ?? GONE };
  }
  const supabase = await createClient();
  const { error } = await supabase.from('plan_entries').insert({
    planned_on: main.plannedOn,
    slot: main.slot,
    recipe_id: input.recipeId,
    meal_id: main.id,
    // A side or dessert is made in the same batch as its main.
    batch: main.batch,
  });
  if (error) return { ok: false, message: describePlanError(error, 'add extra') };
  return { ok: true, plannedOn: main.plannedOn };
}

/** Swap the recipe of one planned meal. The day and kind stay the same. */
export async function swapPlanEntry(input: SwapInput): Promise<MutationResult> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .update({ recipe_id: input.recipeId })
    .eq('id', input.entryId)
    .select('planned_on');
  if (error) return { ok: false, message: describePlanError(error, 'swap plan entry') };
  const row = data[0];
  if (!row) return { ok: false, message: GONE };
  return { ok: true, plannedOn: row.planned_on };
}

/** Take one meal off the plan. */
export async function removePlanEntry(entryId: string): Promise<MutationResult> {
  // A cooked meal keeps its place until the cooking is undone.
  const entry = await getPlanEntry(entryId);
  const refusal = entry ? removeRefusal(entry) : null;
  if (refusal !== null) return { ok: false, message: refusal };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .delete()
    .eq('id', entryId)
    .select('planned_on');
  if (error) return { ok: false, message: describePlanError(error, 'remove plan entry') };
  const row = data[0];
  if (!row) return { ok: false, message: GONE };
  return { ok: true, plannedOn: row.planned_on };
}

/**
 * Set the batch of a planned meal (#381). Its sides and dessert take the same
 * batch, in one write, so the meal is always at one batch. Only a recipe main
 * that is not cooked can have one.
 */
export async function setPlanBatch(input: BatchInput): Promise<MutationResult> {
  const entry = await getPlanEntry(input.entryId);
  if (entry === null) return { ok: false, message: GONE };
  if (!canHaveBatch(entry)) {
    return { ok: false, message: 'A batch can be set on a meal that has not been cooked yet.' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .update({ batch: input.batch })
    .or(`id.eq.${entry.id},meal_id.eq.${entry.id}`)
    .select('planned_on');
  if (error) return { ok: false, message: describePlanError(error, 'set plan batch') };
  if (data.length === 0) return { ok: false, message: GONE };
  return { ok: true, plannedOn: entry.plannedOn };
}
