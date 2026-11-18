/**
 * Option lists: a few choices, favouring recipes not made recently.
 *
 * Plain `YYYY-MM-DD` calendar dates, as in `week.ts`. Pass the household
 * date from `household_today()` as `today`.
 */

export const MIN_OPTION_COUNT = 3;
export const MAX_OPTION_COUNT = 5;

/** A recipe that may be offered, with what the cooked log says about it. */
export interface OptionCandidate {
  readonly id: string;
  /** The last day it was cooked, or null when it never was. */
  readonly lastCookedOn: string | null;
  readonly cookCount: number;
}

const MS_PER_DAY = 86_400_000;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/** True when cooked within `windowDays` of `today`. Never cooked is not recent. */
export function isRecentlyCooked(
  lastCookedOn: string | null,
  today: string,
  windowDays: number,
): boolean {
  return lastCookedOn !== null && daysBetween(lastCookedOn, today) < windowDays;
}

function clampCount(count: number): number {
  if (!Number.isFinite(count)) return MIN_OPTION_COUNT;
  return Math.min(MAX_OPTION_COUNT, Math.max(MIN_OPTION_COUNT, Math.trunc(count)));
}

/**
 * Pick the options to show. Recipes not cooked within the window come
 * first; the rest follow, so a short book still fills the list. Within
 * each group the one cooked longest ago leads, and a recipe never cooked
 * counts as the longest ago. Ties go to the one cooked fewer times, then
 * to the smaller id, so the same input always gives the same list.
 * `count` is cut to 3 to 5; fewer come back when there are fewer candidates.
 */
export function rankOptions<T extends OptionCandidate>(
  candidates: readonly T[],
  today: string,
  windowDays: number,
  count: number,
): T[] {
  const keyed = candidates.map((candidate) => ({
    candidate,
    recent: isRecentlyCooked(candidate.lastCookedOn, today, windowDays),
  }));
  keyed.sort(
    (a, b) =>
      Number(a.recent) - Number(b.recent) ||
      // Never cooked ('' ) sorts before any date. Same-length ISO dates sort as text.
      (a.candidate.lastCookedOn ?? '').localeCompare(b.candidate.lastCookedOn ?? '') ||
      a.candidate.cookCount - b.candidate.cookCount ||
      (a.candidate.id < b.candidate.id ? -1 : a.candidate.id > b.candidate.id ? 1 : 0),
  );
  return keyed.slice(0, clampCount(count)).map(({ candidate }) => candidate);
}
