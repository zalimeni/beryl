// Which days of a plan week fold into one row, and the count shown on it
// (#445). Pure.

import { noteKey, DAY_OFF } from './notes';

const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });

/** "Mon" for "2026-11-16". Plan dates have no time, so they are read in UTC. */
function shortWeekday(date: string): string {
  return weekdayFormat.format(new Date(`${date}T00:00:00Z`));
}

/** How the days of a week are shown against the focus day. */
export interface WeekSplit {
  /** Days folded into the "Earlier" row, in order. Empty when there is no row. */
  readonly folded: readonly string[];
  /** Days shown as full cards, in order. */
  readonly shown: readonly string[];
  /** `current` folds days before the focus. `past` folds the whole week. `future` folds none. */
  readonly kind: 'current' | 'past' | 'future';
}

/**
 * Split a week's `days` against the day in focus. The current week (the one
 * that holds the focus) folds the days before it. A past week folds all its
 * days. A future week shows them all.
 */
export function splitWeek(days: readonly string[], focusDate: string): WeekSplit {
  const last = days[days.length - 1];
  if (last === undefined || last < focusDate) return { folded: days, shown: [], kind: 'past' };
  const folded = days.filter((day) => day < focusDate);
  if (folded.length === 0 && days[0] !== undefined && days[0] > focusDate) {
    return { folded: [], shown: days, kind: 'future' };
  }
  return { folded, shown: days.filter((day) => day >= focusDate), kind: 'current' };
}

/** The part of a plan row the count needs. */
export interface CountedEntry {
  readonly plannedOn: string;
  readonly mealId: string | null;
  readonly recipeId: string | null;
  readonly slot: string;
  readonly note: string | null;
  readonly cookedId: string | null;
}

/**
 * The count for a folded row, such as "Mon – Fri · 2 cooked · 2 not marked ·
 * 1 day off". `cooked` counts meals marked cooked, planned or not. `not
 * marked` counts planned meals (a recipe main that is not Leftovers) with no
 * cooked mark. `day off` counts days with a Day off note. Parts that are zero
 * are left out. A row with nothing in it says "Nothing planned".
 */
export function foldSummary(
  days: readonly string[],
  entries: readonly CountedEntry[],
  unplannedCooked: number,
): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) return '';
  const range =
    first === last ? shortWeekday(first) : `${shortWeekday(first)} – ${shortWeekday(last)}`;
  const inRange = entries.filter((entry) => days.includes(entry.plannedOn));
  const counted = inRange.filter(
    (entry) => entry.mealId === null && entry.recipeId !== null && entry.slot !== 'leftovers',
  );
  const cooked = counted.filter((entry) => entry.cookedId !== null).length + unplannedCooked;
  const notMarked = counted.length - counted.filter((entry) => entry.cookedId !== null).length;
  const dayOff = new Set(
    inRange
      .filter((entry) => entry.note !== null && noteKey(entry.note) === noteKey(DAY_OFF))
      .map((entry) => entry.plannedOn),
  ).size;
  const parts = [
    cooked > 0 ? `${cooked} cooked` : null,
    notMarked > 0 ? `${notMarked} not marked` : null,
    dayOff > 0 ? `${dayOff} day off` : null,
  ].filter((part): part is string => part !== null);
  return [range, ...(parts.length > 0 ? parts : ['Nothing planned'])].join(' · ');
}
