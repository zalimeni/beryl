/**
 * Which day the plan puts first (#445).
 *
 * The plan follows the household's evening, not the calendar. From 10pm in
 * the household time zone it moves to the next day, so the card for tomorrow
 * is the one in focus while people plan. That card keeps its day name until
 * 4am, and is called "today" from 4am. Before 4am the calendar date has
 * already turned over, and the same card is still in focus.
 *
 * | Local time    | Focus day         | Label     |
 * | ------------- | ----------------- | --------- |
 * | 04:00 - 21:59 | the local date    | `today`   |
 * | 22:00 - 23:59 | the next date     | `dayName` |
 * | 00:00 - 03:59 | the local date    | `dayName` |
 *
 * It takes an instant and an IANA zone, so daylight saving is `Intl`'s
 * business. An empty or unknown zone means UTC, as `household_today()` does.
 */

import { localDate } from '../preferences/local-date';
import { addDays } from './week';

/** From this hour (local, 24-hour clock) the plan moves to the next day. */
export const DAY_MOVES_AT_HOUR = 22;
/** From this hour the focus card is called "today" again. */
export const TODAY_RETURNS_AT_HOUR = 4;

/** What a card in focus is called: "Today", or its day name. */
export type FocusLabel = 'today' | 'dayName';

export interface FocusDay {
  /** The day whose card is in focus, as `YYYY-MM-DD`. */
  readonly focusDate: string;
  /** `today` from 4am to 10pm. `dayName` from 10pm to 4am. */
  readonly label: FocusLabel;
}

/** The local hour (0 to 23) at `now` in `timeZone`. A bad zone gives the UTC hour. */
function localHour(now: Date, timeZone: string | null | undefined): number {
  const read = (zone: string): number => {
    const hour = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      hour: 'numeric',
    })
      .formatToParts(now)
      .find((part) => part.type === 'hour')?.value;
    return Number(hour);
  };
  if (timeZone) {
    try {
      return read(timeZone);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return read('UTC');
}

/** The focus day and its label at `now` in the household's `timeZone`. */
export function focusDay(now: Date, timeZone: string | null | undefined): FocusDay {
  const date = localDate(now, timeZone);
  const hour = localHour(now, timeZone);
  if (hour >= DAY_MOVES_AT_HOUR) return { focusDate: addDays(date, 1), label: 'dayName' };
  if (hour < TODAY_RETURNS_AT_HOUR) return { focusDate: date, label: 'dayName' };
  return { focusDate: date, label: 'today' };
}
