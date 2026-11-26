import 'server-only';
import { createClient } from '../supabase/server';
import { listPlanEntries, loadPlanWeek } from './queries';
import { LEFTOVER_COOKED_DAYS, leftoverRecipeIds } from './select';
import { addDays } from '@beryl/core';

/**
 * The recipes that can be leftovers on `day` (#350): planned meals on
 * earlier days of the plan week that are not leftovers, and meals cooked in
 * the seven days before. Newest first, each once. Both reads run as the
 * signed-in user. The choice is in `leftoverRecipeIds`.
 */
export async function loadLeftoverRecipeIds(day: string): Promise<string[]> {
  const supabase = await createClient();
  const week = await loadPlanWeek(day);
  const weekStart = week.days[0]!;
  const [entries, cooked] = await Promise.all([
    listPlanEntries(weekStart, addDays(day, -1)),
    supabase
      .from('cooked_meals')
      .select('recipe_id, cooked_on')
      .gte('cooked_on', addDays(day, -LEFTOVER_COOKED_DAYS))
      .lt('cooked_on', day),
  ]);
  if (cooked.error) throw new Error('load cooked meals', { cause: cooked.error });
  return leftoverRecipeIds(
    day,
    weekStart,
    entries.flatMap((entry) =>
      entry.slot === 'leftovers' || entry.recipeId === null
        ? []
        : [{ recipeId: entry.recipeId, on: entry.plannedOn }],
    ),
    cooked.data.map((row) => ({ recipeId: row.recipe_id, on: row.cooked_on })),
  );
}
