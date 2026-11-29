// Dates and counts on the plan, for people. Pure.

import type { PlanVersusActual } from '@beryl/core';
//
// Plan dates are calendar dates with no time, so they are formatted in UTC,
// which leaves the day as written.

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

const shortFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function asDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

const nameFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });

/** "Monday" for "2026-11-16". */
export function dayName(date: string): string {
  return nameFormat.format(asDate(date));
}

/** "Monday 16 November" for "2026-11-16". */
export function dayLabel(date: string): string {
  return dayFormat.format(asDate(date)).replace(',', '');
}

/** "16 Nov 2026" for "2026-11-16". */
export function dateLabel(date: string): string {
  return shortFormat.format(asDate(date));
}

/** "16 Nov 2026 to 22 Nov 2026" for a week's first and last dates. */
export function weekRangeLabel(first: string, last: string): string {
  return `${shortFormat.format(asDate(first))} to ${shortFormat.format(asDate(last))}`;
}

function unplannedMeals(count: number): string {
  return count === 1 ? '1 unplanned meal' : `${count} unplanned meals`;
}

/**
 * One line of plan versus actual for a week, such as "Cooked 2 of 4
 * planned meals. 1 not cooked. 1 unplanned meal cooked." Null when the week
 * has nothing planned or cooked.
 */
export function planVersusActualLabel(summary: PlanVersusActual): string | null {
  const parts: string[] = [];
  if (summary.planned > 0) {
    const noun = summary.planned === 1 ? 'planned meal' : 'planned meals';
    parts.push(`Cooked ${summary.cooked} of ${summary.planned} ${noun}.`);
  }
  if (summary.missed > 0) parts.push(`${summary.missed} not cooked.`);
  if (summary.unplanned > 0) parts.push(`${unplannedMeals(summary.unplanned)} cooked.`);
  return parts.length > 0 ? parts.join(' ') : null;
}
