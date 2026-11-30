// What the recipe picker shows for each recipe, and which recipes lead (#450). Pure.

import type { RecipeCourse } from '@beryl/core';
import { formatMinutes } from '../recipes/format';
import type { PlanSlot } from './options';

/** The kinds of meal whose list shows mains first. */
const MAINS_FIRST_SLOTS: readonly PlanSlot[] = ['weeknight_meal', 'prep_session'];

/**
 * True when the list should hold only mains until the person asks for every
 * course: adding a Weeknight meal or a Prep session, with no search. A search
 * always looks at every recipe, as does `all` (the person asked), a swap, a
 * side or dessert, logging a cooked meal, and the other kinds.
 */
export function mainsOnly(opts: {
  readonly addingMeal: boolean;
  readonly slot: PlanSlot;
  readonly searched: boolean;
  readonly allCourses: boolean;
}): boolean {
  return (
    opts.addingMeal && MAINS_FIRST_SLOTS.includes(opts.slot) && !opts.searched && !opts.allCourses
  );
}

/** Keep the recipes with the course `main`, in the order given. */
export function onlyMains<T extends { readonly courses: readonly RecipeCourse[] }>(
  recipes: readonly T[],
): T[] {
  return recipes.filter((recipe) => recipe.courses.includes('main'));
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * The one muted line under a recipe's title: its course and its total time,
 * such as "Main · 45 min". Total time is active plus unattended time. A part
 * that is not known is left out, and a recipe with no course says so.
 */
export function pickDetail(
  courses: readonly RecipeCourse[],
  active: number | null,
  unattended: number | null,
): string {
  const course = courses.length > 0 ? courses.map(capitalize).join(', ') : 'No course';
  if (active === null && unattended === null) return course;
  return `${course} · ${formatMinutes((active ?? 0) + (unattended ?? 0))}`;
}
