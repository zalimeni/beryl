import { formatMinutes } from '../../../../lib/recipes/format';
import { COURSE_LABELS, STATUS_LABELS } from '../../../../lib/recipes/options';
import type { RecipeCourse, RecipeStatus } from '../../../../lib/recipes/types';

/**
 * The one muted line under the title: course, hands-on time, cooking time and
 * status, such as "Main · 15 min prep · 25 min cook · Keep". A part that is
 * not known is left out. Courses are joined with a slash ("Main / Side").
 */
export function recipeSummary(recipe: {
  courses: readonly RecipeCourse[];
  active_minutes: number | null;
  unattended_minutes: number | null;
  status: RecipeStatus;
}): string {
  const parts: string[] = [];
  if (recipe.courses.length > 0) {
    parts.push(recipe.courses.map((course) => COURSE_LABELS[course]).join(' / '));
  }
  if (recipe.active_minutes !== null) parts.push(`${formatMinutes(recipe.active_minutes)} prep`);
  if (recipe.unattended_minutes !== null) {
    parts.push(`${formatMinutes(recipe.unattended_minutes)} cook`);
  }
  parts.push(STATUS_LABELS[recipe.status]);
  return parts.join(' · ');
}
