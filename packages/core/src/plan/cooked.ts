/**
 * The cooked log against the plan.
 *
 * Plain `YYYY-MM-DD` calendar dates, as in `week.ts`. Pass the household
 * date from `household_today()` as `today`.
 */

import { isPlanDate } from './week';

/**
 * The day to record when a planned meal is marked cooked. A meal planned
 * for today or earlier was cooked on its planned day. A meal planned for a
 * later day was cooked early, so it is recorded today. Nothing is recorded
 * in the future.
 */
export function cookedOnFor(plannedOn: string, today: string): string {
  // Same-length ISO dates sort as text in date order.
  return plannedOn <= today ? plannedOn : today;
}

/** True when a meal may be logged as cooked on `date`: a plan date no later than today. */
export function canLogCookedOn(date: unknown, today: string): date is string {
  return isPlanDate(date) && date <= today;
}

/** One planned meal, and whether it was cooked. */
export interface PlannedMeal {
  readonly plannedOn: string;
  readonly cooked: boolean;
}

/** Plan versus actual for a span of days, such as a plan week. */
export interface PlanVersusActual {
  /** Meals on the plan. */
  readonly planned: number;
  /** Planned meals that were cooked. */
  readonly cooked: number;
  /** Planned meals on a day before today that were not cooked. */
  readonly missed: number;
  /** Planned meals on today or later that are not cooked yet. */
  readonly upcoming: number;
  /** Meals cooked that were not on the plan. */
  readonly unplanned: number;
}

/** Count plan versus actual. `unplanned` is the number of cooked meals with no plan entry. */
export function planVersusActual(
  meals: readonly PlannedMeal[],
  unplanned: number,
  today: string,
): PlanVersusActual {
  let cooked = 0;
  let missed = 0;
  for (const meal of meals) {
    if (meal.cooked) cooked += 1;
    else if (meal.plannedOn < today) missed += 1;
  }
  const planned = meals.length;
  return { planned, cooked, missed, upcoming: planned - cooked - missed, unplanned };
}
