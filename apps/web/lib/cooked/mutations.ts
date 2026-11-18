import 'server-only';
import { canLogCookedOn, cookedOnFor } from '@beryl/core';
import { getPlanEntry, loadHouseholdToday } from '../plan/queries';
import { createClient } from '../supabase/server';

export type CookedResult =
  | { readonly ok: true; readonly cookedOn: string }
  | { readonly ok: false; readonly message: string };

const PG_UNIQUE_VIOLATION = '23505';
const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_INSUFFICIENT_PRIVILEGE = '42501';

/** A short message for a failed cooked-log write. Unexpected errors are logged by code only. */
export function describeCookedError(error: { code?: string }, action: string): string {
  switch (error.code) {
    case PG_UNIQUE_VIOLATION:
      return 'That meal is already marked cooked.';
    case PG_FOREIGN_KEY_VIOLATION:
      return 'That recipe or meal was not found. It may have been deleted.';
    case PG_INSUFFICIENT_PRIVILEGE:
      return 'You do not have permission to do that.';
    default:
      console.error(`${action} failed`, { code: error.code });
      return 'Something went wrong. Try again.';
  }
}

type Row = { cooked_on: string; recipe_id: string; plan_entry_id?: string };

async function insertCooked(row: Row, action: string): Promise<CookedResult> {
  const supabase = await createClient();
  const { error } = await supabase.from('cooked_meals').insert(row);
  if (error) return { ok: false, message: describeCookedError(error, action) };
  return { ok: true, cookedOn: row.cooked_on };
}

/**
 * Mark one planned meal cooked. The recipe comes from the plan entry, so
 * the log matches the plan. A meal planned for a later day is recorded today.
 */
export async function markPlannedCooked(entryId: string): Promise<CookedResult> {
  const [entry, today] = await Promise.all([getPlanEntry(entryId), loadHouseholdToday()]);
  if (!entry) {
    return {
      ok: false,
      message: 'That meal is no longer on the plan. Reload the page to see the latest.',
    };
  }
  return insertCooked(
    {
      cooked_on: cookedOnFor(entry.plannedOn, today),
      recipe_id: entry.recipeId,
      plan_entry_id: entry.id,
    },
    'mark planned meal cooked',
  );
}

/** Log a meal that was not on the plan, on today or an earlier day. */
export async function logUnplannedCooked(
  recipeId: string,
  cookedOn: string,
): Promise<CookedResult> {
  const today = await loadHouseholdToday();
  if (!canLogCookedOn(cookedOn, today)) {
    return { ok: false, message: 'A meal can only be logged for today or an earlier day.' };
  }
  return insertCooked({ cooked_on: cookedOn, recipe_id: recipeId }, 'log unplanned meal');
}

/**
 * Log a recipe as cooked today, from its recipe page. When the recipe is
 * planned for today and not cooked yet, that planned meal is the one
 * marked, so plan versus actual stays right.
 */
export async function logCookedToday(recipeId: string): Promise<CookedResult> {
  const today = await loadHouseholdToday();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .select('id, cooked_meals(id)')
    .eq('recipe_id', recipeId)
    .eq('planned_on', today)
    .overrideTypes<{ id: string; cooked_meals: { id: string } | null }[], { merge: false }>();
  if (error) return { ok: false, message: describeCookedError(error, 'find planned meal') };
  const planned = data.find((row) => row.cooked_meals === null);
  return insertCooked(
    { cooked_on: today, recipe_id: recipeId, ...(planned ? { plan_entry_id: planned.id } : {}) },
    'log cooked today',
  );
}

/** Undo one cooked meal. A planned meal goes back to not cooked. */
export async function undoCooked(cookedId: string): Promise<CookedResult> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('cooked_meals')
    .delete()
    .eq('id', cookedId)
    .select('cooked_on');
  if (error) return { ok: false, message: describeCookedError(error, 'undo cooked meal') };
  const row = data[0];
  if (!row) return { ok: false, message: 'That meal is no longer in the log. Reload the page.' };
  return { ok: true, cookedOn: row.cooked_on };
}
