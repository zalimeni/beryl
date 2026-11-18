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

/** FNV-1a, 32 bits, with a final mix, over the UTF-16 code units of `text`. Pure and stable. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // Final mix, so ids that differ in one character spread apart.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** A fixed shuffle key for a recipe on a day: same day, same key. */
export function dailyKey(id: string, today: string): number {
  return fnv1a(`${id}:${today}`);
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
 * to a shuffle seeded by the date (a hash of the id and `today`), then the
 * id. The same input on the same day gives the same list, and a new day
 * gives a new order among equals, so a fresh book does not repeat itself.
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
      dailyKey(a.candidate.id, today) - dailyKey(b.candidate.id, today) ||
      (a.candidate.id < b.candidate.id ? -1 : a.candidate.id > b.candidate.id ? 1 : 0),
  );
  return keyed.slice(0, clampCount(count)).map(({ candidate }) => candidate);
}
