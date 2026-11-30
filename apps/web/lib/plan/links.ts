// Addresses for the plan pages. Pure.

/** The day's anchor id on the week page. */
export function dayAnchor(date: string): string {
  return `day-${date}`;
}

/** The week that holds `date`, optionally scrolled to one day. */
export function weekHref(date: string, day?: string): string {
  const base = `/plan?week=${date}`;
  return day ? `${base}#${dayAnchor(day)}` : base;
}

/** The recipe picker, to add a meal on `date` or to swap one planned meal. */
export function pickHref(date: string, swapEntryId?: string): string {
  const params = new URLSearchParams({ on: date });
  if (swapEntryId) params.set('swap', swapEntryId);
  return `/plan/add?${params.toString()}`;
}

/**
 * The step before a swap that has leftovers (#448): the picker with the new
 * recipe chosen in `to`. `changed` adds a note that the leftovers changed.
 */
export function swapStepHref(
  date: string,
  entryId: string,
  recipeId: string,
  changed = false,
): string {
  const params = new URLSearchParams({ on: date, swap: entryId, to: recipeId });
  if (changed) params.set('changed', '1');
  return `/plan/add?${params.toString()}`;
}

/** The picker to add a side or a dessert to the meal whose main is `mealId`. */
export function pickExtraHref(date: string, mealId: string, kind: 'side' | 'dessert'): string {
  return `/plan/add?${new URLSearchParams({ on: date, meal: mealId, kind }).toString()}`;
}

/** The recipe picker, to log a meal cooked on `date` that was not planned. */
export function logHref(date: string): string {
  return `/plan/add?${new URLSearchParams({ on: date, log: '1' }).toString()}`;
}

/**
 * The picker for a new meal on `date` with a kind chosen, keeping the search
 * text. The kind is in the address so the list can follow it (#350). `all`
 * shows every recipe for Leftovers. `courses` is 'all' to list every course
 * for a meal that lists mains first (#450).
 */
export function kindHref(
  date: string,
  slot: string,
  query = '',
  all = false,
  allCourses = false,
): string {
  const params = new URLSearchParams({ on: date, slot });
  if (query) params.set('q', query);
  if (all) params.set('all', '1');
  if (allCourses) params.set('courses', 'all');
  return `/plan/add?${params.toString()}`;
}

/** The id of the leftovers prompt on the week page. */
export const LEFTOVERS_ANCHOR = 'leftovers';

/** The week of a cooked meal with the "Leftovers?" prompt open for it (#372). */
export function leftoversHref(date: string, entryId: string): string {
  return `/plan?${new URLSearchParams({ week: date, leftovers: entryId }).toString()}#${LEFTOVERS_ANCHOR}`;
}
