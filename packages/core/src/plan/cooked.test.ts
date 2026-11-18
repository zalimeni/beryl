import { describe, expect, it } from 'vitest';
import { canLogCookedOn, cookedOnFor, planVersusActual } from './cooked';

const TODAY = '2026-11-18';

describe('cookedOnFor', () => {
  it.each([
    ['a past planned day', '2026-11-16', '2026-11-16'],
    ['today', TODAY, TODAY],
    ['a later planned day', '2026-11-20', TODAY],
    ['next year', '2027-01-02', TODAY],
  ])('records %s', (_name, plannedOn, expected) => {
    expect(cookedOnFor(plannedOn, TODAY)).toBe(expected);
  });
});

describe('canLogCookedOn', () => {
  it.each([
    ['today', TODAY, true],
    ['yesterday', '2026-11-17', true],
    ['the first plan date', '2000-01-01', true],
    ['tomorrow', '2026-11-19', false],
    ['before the plan range', '1999-12-31', false],
    ['a non-date', '2026-02-30', false],
    ['an empty string', '', false],
    ['a number', 20261118, false],
  ])('%s', (_name, date, expected) => {
    expect(canLogCookedOn(date, TODAY)).toBe(expected);
  });
});

describe('planVersusActual', () => {
  const cooked = (plannedOn: string) => ({ plannedOn, cooked: true });
  const notCooked = (plannedOn: string) => ({ plannedOn, cooked: false });

  it.each([
    ['an empty week', [], 0, { planned: 0, cooked: 0, missed: 0, upcoming: 0, unplanned: 0 }],
    [
      'only unplanned meals',
      [],
      2,
      { planned: 0, cooked: 0, missed: 0, upcoming: 0, unplanned: 2 },
    ],
    [
      'a mixed week',
      [cooked('2026-11-16'), notCooked('2026-11-17'), notCooked(TODAY), cooked('2026-11-20')],
      1,
      { planned: 4, cooked: 2, missed: 1, upcoming: 1, unplanned: 1 },
    ],
    [
      'a past week with nothing cooked',
      [notCooked('2026-11-09'), notCooked('2026-11-10')],
      0,
      { planned: 2, cooked: 0, missed: 2, upcoming: 0, unplanned: 0 },
    ],
  ])('counts %s', (_name, meals, unplanned, expected) => {
    expect(planVersusActual(meals, unplanned, TODAY)).toEqual(expected);
  });
});
