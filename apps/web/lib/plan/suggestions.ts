import 'server-only';
import { rankOptions, type OptionCandidate, type RecipeCourse } from '@beryl/core';
import { createClient } from '../supabase/server';
import { MAX_LIMIT, parseFilters } from '../recipes/filters';
import { listRecipes } from '../recipes/queries';
import { loadRecipeCourses } from './courses';

export interface Suggestion {
  readonly id: string;
  readonly title: string;
}

type Candidate = OptionCandidate & { title: string };

/**
 * The ranked options for the picker: recipes that are not retired, those not
 * cooked within the household's recency window first. The option count and
 * window come from `household_settings`; the cook dates from
 * `recipe_cook_stats`. Both read as the signed-in user. Recipes in `exclude` are left
 * out, such as the recipe a swap replaces or the recipes already in a meal. Recipes with `course` are ranked
 * first. Recipes with no course fill any places left. Recipes of other
 * courses are not suggested.
 */
export async function loadSuggestions(
  today: string,
  exclude: readonly string[],
  course: RecipeCourse,
): Promise<Suggestion[]> {
  const supabase = await createClient();
  const [settings, stats, recipes, courses] = await Promise.all([
    supabase.from('household_settings').select('option_count, recency_window_days').maybeSingle(),
    supabase.from('recipe_cook_stats').select('recipe_id, cook_count, last_cooked_on'),
    listRecipes({ ...parseFilters({}), limit: MAX_LIMIT }),
    loadRecipeCourses(),
  ]);
  if (settings.error) throw new Error('load option settings', { cause: settings.error });
  if (stats.error) throw new Error('load cook stats', { cause: stats.error });
  if (!settings.data) return [];

  const cooked = new Map(stats.data.map((row) => [row.recipe_id, row]));
  const candidates: Candidate[] = recipes.items
    .filter((recipe) => !exclude.includes(recipe.id))
    .map((recipe) => ({
      id: recipe.id,
      title: recipe.title,
      lastCookedOn: cooked.get(recipe.id)?.last_cooked_on ?? null,
      cookCount: cooked.get(recipe.id)?.cook_count ?? 0,
    }));
  const { option_count: count, recency_window_days: window } = settings.data;
  const own = candidates.filter((c) => courses.get(c.id)?.includes(course));
  const uncoursed = candidates.filter((c) => (courses.get(c.id) ?? []).length === 0);
  const first = rankOptions(own, today, window, count);
  // rankOptions cuts its count to 3 to 5, so cut again to the places left.
  const rest = rankOptions(uncoursed, today, window, count).slice(
    0,
    Math.max(0, count - first.length),
  );
  return [...first, ...rest].map(({ id, title }) => ({ id, title }));
}
