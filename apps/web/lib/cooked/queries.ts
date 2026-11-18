import 'server-only';
import { createClient } from '../supabase/server';

/** One cooked meal that was not on the plan, with its recipe's title. */
export interface UnplannedMeal {
  readonly id: string;
  readonly cookedOn: string;
  readonly recipeId: string;
  readonly recipeTitle: string;
}

type UnplannedRow = {
  id: string;
  cooked_on: string;
  recipe_id: string;
  recipes: { title: string } | null;
};

/** The unplanned meals cooked from `first` to `last`, inclusive, by day and title. */
export async function listUnplannedMeals(first: string, last: string): Promise<UnplannedMeal[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('cooked_meals')
    .select('id, cooked_on, recipe_id, recipes(title)')
    .is('plan_entry_id', null)
    .gte('cooked_on', first)
    .lte('cooked_on', last)
    .order('cooked_on')
    .overrideTypes<UnplannedRow[], { merge: false }>();
  if (error) throw new Error('list unplanned meals', { cause: error });
  return data
    .map((row) => ({
      id: row.id,
      cookedOn: row.cooked_on,
      recipeId: row.recipe_id,
      recipeTitle: row.recipes?.title ?? '',
    }))
    .sort(
      (a, b) => a.cookedOn.localeCompare(b.cookedOn) || a.recipeTitle.localeCompare(b.recipeTitle),
    );
}

/** How often a recipe was cooked, and when last. */
export interface CookStats {
  readonly cookCount: number;
  readonly lastCookedOn: string | null;
}

/** Cook stats for one recipe. A recipe never cooked has a count of zero. */
export async function getCookStats(recipeId: string): Promise<CookStats> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('recipe_cook_stats')
    .select('cook_count, last_cooked_on')
    .eq('recipe_id', recipeId)
    .maybeSingle();
  if (error) throw new Error('get cook stats', { cause: error });
  return { cookCount: data?.cook_count ?? 0, lastCookedOn: data?.last_cooked_on ?? null };
}
