import { describe, expect, it } from 'vitest';
import {
  frozenOfferFrom,
  householdSize,
  leftoversAnswered,
  leftoverDays,
  nextFreeDay,
  shouldAskLeftovers,
  type AskInput,
} from './leftovers';

describe('householdSize', () => {
  it.each([
    ['nothing set', null, null, null],
    ['adults only', 2, null, 2],
    ['children only', null, 3, 3],
    ['both', 2, 1, 3],
    ['both zero', 0, 0, null],
    ['zero and null', 0, null, null],
  ])('%s', (_name, adults, children, expected) => {
    expect(householdSize(adults, children)).toBe(expected);
  });
});

describe('shouldAskLeftovers', () => {
  const base: AskInput = {
    enabled: true,
    slot: 'weeknight_meal',
    servings: 6,
    batch: 1,
    size: 3,
  };
  it.each([
    ['setting off', { enabled: false }, false],
    ['6 servings, 3 people', {}, true],
    ['servings equal to the size', { servings: 3 }, false],
    ['servings below the size', { servings: 2 }, false],
    ['one more serving than people', { servings: 4 }, true],
    ['a double batch of a small recipe', { servings: 2, batch: 2 }, true],
    ['a half batch', { servings: 6, batch: 0.5 }, false],
    ['servings unknown', { servings: null }, true],
    ['size not set', { size: null }, true],
    ['size and servings unknown', { size: null, servings: null }, true],
    ['setting off and servings unknown', { enabled: false, servings: null }, false],
    ['a prep session', { slot: 'prep_session' }, false],
    ['a frozen meal', { slot: 'frozen' }, false],
    ['leftovers', { slot: 'leftovers' }, false],
  ] as const)('%s', (_name, change, expected) => {
    expect(shouldAskLeftovers({ ...base, ...change })).toBe(expected);
  });
});

describe('leftoverDays', () => {
  it.each([
    // Monday 2026-11-23 starts the week, so the window ends Sunday 2026-12-06.
    ['Monday', '2026-11-23', 1, '2026-11-24', '2026-12-06', 13],
    ['Wednesday', '2026-11-25', 1, '2026-11-26', '2026-12-06', 11],
    ['the last day of the week', '2026-11-29', 1, '2026-11-30', '2026-12-06', 7],
    // A week that starts on Saturday (planning day 6): 2026-11-21 to 2026-11-27.
    ['a Saturday planning day', '2026-11-25', 6, '2026-11-26', '2026-12-04', 9],
  ])('%s', (_name, cookedOn, startsOn, first, last, count) => {
    const days = leftoverDays(cookedOn, startsOn);
    expect(days[0]).toBe(first);
    expect(days.at(-1)).toBe(last);
    expect(days).toHaveLength(count);
  });
});

describe('nextFreeDay', () => {
  const days = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];
  it.each([
    ['nothing planned', [], '2026-11-26'],
    ['the first day is busy', ['2026-11-26'], '2026-11-27'],
    ['a gap after busy days', ['2026-11-26', '2026-11-27'], '2026-11-28'],
    ['a busy day then a gap then busy', ['2026-11-26', '2026-11-28'], '2026-11-27'],
    ['every day busy falls back to the first', days, '2026-11-26'],
  ])('%s', (_name, busy, expected) => {
    expect(nextFreeDay(days, new Set(busy))).toBe(expected);
  });

  it('is null with no days', () => {
    expect(nextFreeDay([], new Set())).toBeNull();
  });
});

describe('frozenOfferFrom', () => {
  it.each([
    ['mid year', '2026-11-26', '2026-08-26'],
    ['across a year', '2026-02-10', '2025-11-10'],
    ['a short month', '2026-05-31', '2026-02-28'],
    ['a leap year', '2024-05-31', '2024-02-29'],
    ['January', '2026-01-31', '2025-10-31'],
  ])('%s', (_name, today, expected) => {
    expect(frozenOfferFrom(today)).toBe(expected);
  });
});

describe('leftoversAnswered', () => {
  const planned = (recipeId: string | null, slot: string) => ({ recipeId, slot });
  it.each([
    ['nothing planned, not frozen', false, [], false],
    ['already frozen', true, [], true],
    ['leftovers of the recipe planned', false, [planned('r1', 'leftovers')], true],
    ['leftovers of another recipe', false, [planned('r2', 'leftovers')], false],
    ['the recipe planned as a dinner', false, [planned('r1', 'weeknight_meal')], false],
    ['a leftovers note', false, [planned(null, 'leftovers')], false],
  ])('%s', (_name, frozen, rows, expected) => {
    expect(leftoversAnswered({ frozen, recipeId: 'r1', planned: rows })).toBe(expected);
  });
});
