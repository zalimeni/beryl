import { describe, expect, it } from 'vitest';
import { focusDay } from './focus-day';

// November 2026: New York is UTC-5 (EST), London is UTC+0 (GMT).
// 2026-11-15 is a Sunday, so 2026-11-16 is the Monday.
// DST: New York springs forward on 2026-03-08 (02:00 to 03:00), London on
// 2026-03-29 (01:00 to 02:00).

const NY = 'America/New_York';
const LONDON = 'Europe/London';

describe('focusDay', () => {
  it.each([
    // [name, instant (UTC), zone, focusDate, label]
    ['NY 9:59pm Sunday', '2026-11-16T02:59:00Z', NY, '2026-11-15', 'today'],
    ['NY 10:00pm Sunday', '2026-11-16T03:00:00Z', NY, '2026-11-16', 'dayName'],
    ['NY 11:59pm Sunday', '2026-11-16T04:59:00Z', NY, '2026-11-16', 'dayName'],
    ['NY midnight Monday', '2026-11-16T05:00:00Z', NY, '2026-11-16', 'dayName'],
    ['NY 3:59am Monday', '2026-11-16T08:59:00Z', NY, '2026-11-16', 'dayName'],
    ['NY 4:00am Monday', '2026-11-16T09:00:00Z', NY, '2026-11-16', 'today'],
    ['NY noon Monday', '2026-11-16T17:00:00Z', NY, '2026-11-16', 'today'],
    ['London 9:59pm Sunday', '2026-11-15T21:59:00Z', LONDON, '2026-11-15', 'today'],
    ['London 10:00pm Sunday', '2026-11-15T22:00:00Z', LONDON, '2026-11-16', 'dayName'],
    ['London 3:59am Monday', '2026-11-16T03:59:00Z', LONDON, '2026-11-16', 'dayName'],
    ['London 4:00am Monday', '2026-11-16T04:00:00Z', LONDON, '2026-11-16', 'today'],
    // The same instant is a different day in each zone.
    ['NY 10pm is London 3am', '2026-11-16T03:00:00Z', LONDON, '2026-11-16', 'dayName'],
    // Month and year ends.
    ['NY 10pm on 30 Nov', '2026-12-01T03:00:00Z', NY, '2026-12-01', 'dayName'],
    ['NY 10pm on 31 Dec', '2027-01-01T03:00:00Z', NY, '2027-01-01', 'dayName'],
    // Daylight saving. NY on 2026-03-08: 01:59 EST then 03:00 EDT.
    ['NY spring-forward 3:59am EDT', '2026-03-08T07:59:00Z', NY, '2026-03-08', 'dayName'],
    ['NY spring-forward 4:00am EDT', '2026-03-08T08:00:00Z', NY, '2026-03-08', 'today'],
    ['NY summer 10:00pm EDT', '2026-07-05T02:00:00Z', NY, '2026-07-05', 'dayName'],
    ['NY summer 9:59pm EDT', '2026-07-05T01:59:00Z', NY, '2026-07-04', 'today'],
    // London on 2026-07-05 is BST (UTC+1): 10pm is 21:00Z.
    ['London summer 10:00pm BST', '2026-07-05T21:00:00Z', LONDON, '2026-07-06', 'dayName'],
    ['London summer 9:59pm BST', '2026-07-05T20:59:00Z', LONDON, '2026-07-05', 'today'],
    // Fall back: NY on 2026-11-01, 1:30am happens twice. Both are before 4am.
    ['NY fall-back first 1:30am', '2026-11-01T05:30:00Z', NY, '2026-11-01', 'dayName'],
    ['NY fall-back second 1:30am', '2026-11-01T06:30:00Z', NY, '2026-11-01', 'dayName'],
  ])('%s', (_name, instant, zone, focusDate, label) => {
    expect(focusDay(new Date(instant), zone)).toEqual({ focusDate, label });
  });

  it.each([
    ['null', null],
    ['empty', ''],
    ['unknown name', 'Not/AZone'],
    ['undefined', undefined],
  ])('uses UTC for a %s zone', (_name, zone) => {
    expect(focusDay(new Date('2026-11-15T22:00:00Z'), zone)).toEqual({
      focusDate: '2026-11-16',
      label: 'dayName',
    });
    expect(focusDay(new Date('2026-11-15T21:59:00Z'), zone)).toEqual({
      focusDate: '2026-11-15',
      label: 'today',
    });
  });

  it('refuses an invalid instant', () => {
    expect(() => focusDay(new Date('nope'), NY)).toThrow(RangeError);
  });
});
