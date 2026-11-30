import 'server-only';
import type { RecipeCourse } from '@beryl/core';
import { createClient } from '../supabase/server';
import { MAX_LIMIT, parseFilters } from '../recipes/filters';
import { listRecipes } from '../recipes/queries';
import { loadRecipeCourses } from './courses';
import { listPlanEntries, loadPlanWeek } from './queries';
import { chooseSuggestions } from './select';

export interface Suggestion {
  readonly id: string;
  readonly title: string;
}

/**
 * The ranked options for the picker: recipes that are not retired, those not
 * cooked within the household's recency window first. The option count and
 * window come from `household_settings`; the cook dates from
 * `recipe_cook_stats`. Both read as the signed-in user. Recipes in `exclude`
 * are left out, such as the recipe a swap replaces or the recipes already in
 * a meal, and so is every recipe planned in the week of `day`, so the list
 * stays full after one is used (#349). The ranking is in `chooseSuggestions`.
 */
export async function loadSuggestions(
  today: string,
  day: string,
  exclude: readonly string[],
  course: RecipeCourse,
  withUncoursed = true,
): Promise<Suggestion[]> {
  const supabase = await createClient();
  const [settings, stats, recipes, courses, week] = await Promise.all([
    supabase.from('household_settings').select('option_count, recency_window_days').maybeSingle(),
    supabase.from('recipe_cook_stats').select('recipe_id, cook_count, last_cooked_on'),
    listRecipes({ ...parseFilters({}), limit: MAX_LIMIT }),
    loadRecipeCourses(),
    loadPlanWeek(day),
  ]);
  if (settings.error) throw new Error('load option settings', { cause: settings.error });
  if (stats.error) throw new Error('load cook stats', { cause: stats.error });
  if (!settings.data) return [];

  const planned = await listPlanEntries(week.days[0]!, week.days[6]!);
  const leftOut = new Set([
    ...exclude,
    ...planned.flatMap((entry) => (entry.recipeId === null ? [] : [entry.recipeId])),
  ]);
  const cooked = new Map(stats.data.map((row) => [row.recipe_id, row]));
  const candidates = recipes.items.map((recipe) => ({
    id: recipe.id,
    title: recipe.title,
    courses: courses.get(recipe.id) ?? [],
    lastCookedOn: cooked.get(recipe.id)?.last_cooked_on ?? null,
    cookCount: cooked.get(recipe.id)?.cook_count ?? 0,
  }));
  const { option_count: count, recency_window_days: window } = settings.data;
  return chooseSuggestions(candidates, leftOut, course, today, window, count, withUncoursed);
}
