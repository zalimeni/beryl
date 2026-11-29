import 'server-only';
import { canLogCookedOn, cookedOnFor } from '@beryl/core';
import { cookedRowsFor, undoFilter, type CookedRow } from './rows';
import { canBeCooked } from '../plan/meals';
import { getPlanEntry, listExtras, loadHouseholdToday } from '../plan/queries';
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

async function insertCooked(rows: readonly CookedRow[], action: string): Promise<CookedResult> {
  const supabase = await createClient();
  // One statement, so a meal and its extras are all cooked or none are.
  const { error } = await supabase.from('cooked_meals').insert([...rows]);
  if (error) return { ok: false, message: describeCookedError(error, action) };
  return { ok: true, cookedOn: rows[0]!.cooked_on };
}

/**
 * Mark one planned meal cooked, and its sides and dessert with it, in one
 * write. The recipes come from the plan, so the log matches the plan. A meal
 * planned for a later day is recorded today. An extra that is already marked
 * cooked is left as it is.
 */
export async function markPlannedCooked(entryId: string): Promise<CookedResult> {
  const [entry, today] = await Promise.all([getPlanEntry(entryId), loadHouseholdToday()]);
  if (!entry) {
    return {
      ok: false,
      message: 'That meal is no longer on the plan. Reload the page to see the latest.',
    };
  }
  // A note (Day off, Order in pizza) is not a cook, and neither is Leftovers.
  if (entry.recipeId === null) {
    return { ok: false, message: 'A note cannot be marked cooked.' };
  }
  if (!canBeCooked(entry)) {
    return { ok: false, message: 'Leftovers are not cooked. Remove them or plan a meal instead.' };
  }
  const extras = entry.mealId === null ? await listExtras(entry.id) : [];
  const cookedOn = cookedOnFor(entry.plannedOn, today);
  return insertCooked(
    cookedRowsFor({ ...entry, recipeId: entry.recipeId }, extras, cookedOn),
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
  return insertCooked([{ cooked_on: cookedOn, recipe_id: recipeId }], 'log unplanned meal');
}

/**
 * Log a recipe as cooked today, from its recipe page. When the recipe is
 * planned for today and not cooked yet, that planned meal is the one
 * marked, so plan versus actual stays right. If it is a main, its sides and
 * dessert are marked cooked with it, in the same write. A cook linked to a
 * planned meal returns that meal's id as `planEntryId`.
 */
export async function logCookedToday(
  recipeId: string,
): Promise<CookedResult & { readonly planEntryId?: string }> {
  const today = await loadHouseholdToday();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .select('id, meal_id, cooked_meals(id)')
    .eq('recipe_id', recipeId)
    .eq('planned_on', today)
    // Leftovers are never cooked, so they are never the planned meal to mark.
    .neq('slot', 'leftovers')
    .overrideTypes<
      { id: string; meal_id: string | null; cooked_meals: { id: string } | null }[],
      { merge: false }
    >();
  if (error) return { ok: false, message: describeCookedError(error, 'find planned meal') };
  const planned = data.find((row) => row.cooked_meals === null);
  if (!planned)
    return insertCooked([{ cooked_on: today, recipe_id: recipeId }], 'log cooked today');
  const extras = planned.meal_id === null ? await listExtras(planned.id) : [];
  const result = await insertCooked(
    cookedRowsFor({ id: planned.id, recipeId, cookedId: null }, extras, today),
    'log cooked today',
  );
  // The planned meal's id lets the page ask about leftovers (#460).
  return result.ok ? { ...result, planEntryId: planned.id } : result;
}

/**
 * Undo one cooked meal. A planned meal goes back to not cooked, and so do
 * its sides and dessert, which were marked cooked with it.
 */
export async function undoCooked(cookedId: string): Promise<CookedResult> {
  const supabase = await createClient();
  const found = await supabase
    .from('cooked_meals')
    .select('plan_entry_id')
    .eq('id', cookedId)
    .maybeSingle();
  if (found.error)
    return { ok: false, message: describeCookedError(found.error, 'find cooked meal') };
  const planEntryId = found.data?.plan_entry_id ?? null;
  const extras = planEntryId === null ? [] : await listExtras(planEntryId);
  const { data, error } = await supabase
    .from('cooked_meals')
    .delete()
    .or(
      undoFilter(
        cookedId,
        extras.map((extra) => extra.id),
      ),
    )
    .select('cooked_on, id');
  if (error) return { ok: false, message: describeCookedError(error, 'undo cooked meal') };
  const row = data.find((r) => r.id === cookedId) ?? data[0];
  if (!row) return { ok: false, message: 'That meal is no longer in the log. Reload the page.' };
  return { ok: true, cookedOn: row.cooked_on };
}
