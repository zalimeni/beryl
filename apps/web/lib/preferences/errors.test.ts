import { describe, expect, it } from 'vitest';
import { describeDbError, isUnknownTimeZoneError } from './errors';
import { weekdayName, WEEKDAYS } from './weekdays';

describe('describeDbError', () => {
  it.each([
    [{ code: '42501', message: 'permission denied' }, 'You do not have permission to do that.'],
    [
      { code: '23514', message: 'violates check constraint' },
      'The database rejected one of the values. Check the form and try again.',
    ],
    [{ code: '08006', message: 'connection failure' }, 'Something went wrong. Try again.'],
    [{ message: 'no code' }, 'Something went wrong. Try again.'],
  ])('describes %j', (error, expected) => {
    expect(describeDbError(error)).toBe(expected);
  });

  it('never repeats the database message', () => {
    expect(describeDbError({ code: '23514', message: 'secret-detail' })).not.toContain(
      'secret-detail',
    );
  });
});

describe('isUnknownTimeZoneError', () => {
  it.each([
    [{ code: '22023', message: 'unknown time zone name: Nope/Nope' }, true],
    [{ code: '23514', message: 'violates check constraint' }, false],
    [{ code: '42501', message: 'permission denied' }, false],
    [{ message: 'no code' }, false],
  ])('classifies %j', (error, expected) => {
    expect(isUnknownTimeZoneError(error)).toBe(expected);
  });
});

describe('weekdays', () => {
  it('lists the seven ISO weekdays in order', () => {
    expect(WEEKDAYS.map((day) => day.value)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(WEEKDAYS[0].label).toBe('Monday');
    expect(WEEKDAYS[6].label).toBe('Sunday');
  });

  it.each([
    [1, 'Monday'],
    [7, 'Sunday'],
    [0, null],
    [8, null],
    [null, null],
    [undefined, null],
  ])('names %s as %s', (value, expected) => {
    expect(weekdayName(value)).toBe(expected);
  });
});
