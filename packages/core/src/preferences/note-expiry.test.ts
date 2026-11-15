import { describe, expect, it } from 'vitest';
import { isIsoWeekday, noteExpiry, weekEndsOnFor } from './note-expiry';

// 2026-11-16 is a Monday. The comments below name the weekday of `today`.
describe('noteExpiry with a Sunday week end', () => {
  it.each([
    ['2026-11-16', 'Mon', '2026-11-22', '2026-11-29'],
    ['2026-11-17', 'Tue', '2026-11-22', '2026-11-29'],
    ['2026-11-20', 'Fri', '2026-11-22', '2026-11-29'],
    ['2026-11-21', 'Sat', '2026-11-22', '2026-11-29'],
    ['2026-11-22', 'Sun, the last day', '2026-11-22', '2026-11-29'],
    ['2026-11-23', 'Mon, next week begins', '2026-11-29', '2026-12-06'],
  ])('from %s (%s)', (today, _weekday, thisWeek, nextWeek) => {
    expect(noteExpiry('this_week', today, 7)).toBe(thisWeek);
    expect(noteExpiry('next_week', today, 7)).toBe(nextWeek);
  });
});

describe('noteExpiry with other week ends', () => {
  it.each([
    // Week ends Friday (planning day Saturday). 2026-11-20 is a Friday.
    [5, '2026-11-20', '2026-11-20', '2026-11-27'],
    [5, '2026-11-21', '2026-11-27', '2026-12-04'],
    [5, '2026-11-16', '2026-11-20', '2026-11-27'],
    // Week ends Monday (planning day Tuesday). 2026-11-16 is a Monday.
    [1, '2026-11-16', '2026-11-16', '2026-11-23'],
    [1, '2026-11-17', '2026-11-23', '2026-11-30'],
    [1, '2026-11-22', '2026-11-23', '2026-11-30'],
    // Week ends Wednesday.
    [3, '2026-11-18', '2026-11-18', '2026-11-25'],
    [3, '2026-11-19', '2026-11-25', '2026-12-02'],
  ])('week ends on %i, today %s', (weekEndsOn, today, thisWeek, nextWeek) => {
    expect(noteExpiry('this_week', today, weekEndsOn)).toBe(thisWeek);
    expect(noteExpiry('next_week', today, weekEndsOn)).toBe(nextWeek);
  });
});

describe('noteExpiry boundaries', () => {
  it.each([
    ['month end', '2026-01-28', 7, '2026-02-01', '2026-02-08'],
    ['month end, 30 days', '2026-04-29', 7, '2026-05-03', '2026-05-10'],
    ['year end', '2026-12-30', 7, '2027-01-03', '2027-01-10'],
    ['year end, on the last day', '2027-01-03', 7, '2027-01-03', '2027-01-10'],
    ['leap day', '2028-02-29', 7, '2028-03-05', '2028-03-12'],
    ['day before a leap day', '2028-02-28', 7, '2028-03-05', '2028-03-12'],
    ['into a leap day', '2028-02-23', 7, '2028-02-27', '2028-03-05'],
    ['next week lands on a leap day', '2028-02-22', 2, '2028-02-22', '2028-02-29'],
    ['not a leap year', '2027-02-25', 7, '2027-02-28', '2027-03-07'],
    ['century, not a leap year', '2100-02-26', 7, '2100-02-28', '2100-03-07'],
    ['century, a leap year', '2000-02-26', 7, '2000-02-27', '2000-03-05'],
    ['next week crosses the year', '2026-12-25', 5, '2026-12-25', '2027-01-01'],
  ])('%s: %s', (_name, today, weekEndsOn, thisWeek, nextWeek) => {
    expect(noteExpiry('this_week', today, weekEndsOn)).toBe(thisWeek);
    expect(noteExpiry('next_week', today, weekEndsOn)).toBe(nextWeek);
  });

  it('returns today for this week when today is the last day of the week', () => {
    expect(noteExpiry('this_week', '2026-11-22', 7)).toBe('2026-11-22');
  });

  it('returns seven days on for next week when today is the last day of the week', () => {
    expect(noteExpiry('next_week', '2026-11-22', 7)).toBe('2026-11-29');
  });

  it('gives a week end that is always the chosen weekday', () => {
    for (let weekEndsOn = 1; weekEndsOn <= 7; weekEndsOn += 1) {
      for (let offset = 0; offset < 400; offset += 1) {
        const today = new Date(Date.UTC(2027, 11, 1 + offset)).toISOString().slice(0, 10);
        const thisWeek = noteExpiry('this_week', today, weekEndsOn);
        const weekday = ((new Date(`${thisWeek}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
        expect(weekday).toBe(weekEndsOn);
        expect(thisWeek >= today).toBe(true);
        expect(noteExpiry('next_week', today, weekEndsOn)).toBe(
          new Date(Date.parse(`${thisWeek}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10),
        );
      }
    }
  });
});

describe('noteExpiry date input', () => {
  it('reads a Date by its local calendar fields', () => {
    // The local Monday, whatever the time zone of the machine.
    expect(noteExpiry('this_week', new Date(2026, 10, 16, 23, 59, 59), 7)).toBe('2026-11-22');
    expect(noteExpiry('this_week', new Date(2026, 10, 16, 0, 0, 0), 7)).toBe('2026-11-22');
  });

  it.each(['', '2026-1-5', '2026/11/16', '2026-11-16T00:00:00Z', ' 2026-11-16', 'tomorrow'])(
    'rejects the malformed date %j',
    (today) => {
      expect(() => noteExpiry('this_week', today, 7)).toThrow(RangeError);
    },
  );

  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '0000-01-01'])(
    'rejects the impossible date %s',
    (today) => {
      expect(() => noteExpiry('this_week', today, 7)).toThrow(RangeError);
    },
  );

  it('rejects an invalid Date', () => {
    expect(() => noteExpiry('this_week', new Date('nope'), 7)).toThrow(RangeError);
  });

  it.each([0, 8, -1, 1.5, Number.NaN])('rejects the week end %s', (weekEndsOn) => {
    expect(() => noteExpiry('this_week', '2026-11-16', weekEndsOn)).toThrow(RangeError);
  });

  it('rejects an unknown choice', () => {
    expect(() => noteExpiry('last_week' as never, '2026-11-16', 7)).toThrow(RangeError);
  });
});

describe('weekEndsOnFor', () => {
  it.each([
    [null, 7],
    [undefined, 7],
    [1, 7],
    [2, 1],
    [3, 2],
    [6, 5],
    [7, 6],
  ])('planning day %s ends the week on %i', (planningDay, expected) => {
    expect(weekEndsOnFor(planningDay)).toBe(expected);
  });

  it.each([0, 8, 2.5])('rejects the planning day %s', (planningDay) => {
    expect(() => weekEndsOnFor(planningDay)).toThrow(RangeError);
  });

  it('puts the planning day on the first day of the next week', () => {
    // Planning on Saturday (6): the week ends Friday, so Saturday starts a new week.
    const end = weekEndsOnFor(6);
    expect(noteExpiry('this_week', '2026-11-20', end)).toBe('2026-11-20');
    expect(noteExpiry('this_week', '2026-11-21', end)).toBe('2026-11-27');
  });
});

describe('isIsoWeekday', () => {
  it.each([1, 4, 7])('accepts %i', (value) => {
    expect(isIsoWeekday(value)).toBe(true);
  });

  it.each([0, 8, 1.5, '3', null, undefined])('rejects %j', (value) => {
    expect(isIsoWeekday(value)).toBe(false);
  });
});
