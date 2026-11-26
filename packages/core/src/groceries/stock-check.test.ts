import { describe, expect, it } from 'vitest';
import {
  asksStock,
  checkedAgo,
  DEFAULT_STOCK_CHECK_DAYS,
  stockCheckInterval,
  stockState,
} from './stock-check';

const yes = (checkedAt: string) => ({ have: true, checkedAt });
const no = (checkedAt: string) => ({ have: false, checkedAt });

describe('stockState', () => {
  it.each([
    ['never answered', null, '2026-11-26T12:00:00Z', 7, null, { status: 'ask' }],
    ['undefined', undefined, '2026-11-26T12:00:00Z', 7, null, { status: 'ask' }],
    [
      'answered today',
      yes('2026-11-26T08:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', have: true, daysAgo: 0 },
    ],
    [
      'answered yesterday, kept (the issue example)',
      yes('2026-11-25T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', have: true, daysAgo: 1 },
    ],
    [
      'need it is kept too',
      no('2026-11-23T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', have: false, daysAgo: 3 },
    ],
    [
      'day 6 of 7 is kept',
      yes('2026-11-20T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', have: true, daysAgo: 6 },
    ],
    [
      'day 7 of 7 asks again',
      yes('2026-11-19T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'ask' },
    ],
    [
      'day 8 of 7 asks again',
      yes('2026-11-18T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'ask' },
    ],
    [
      'an interval of 1 keeps today only',
      yes('2026-11-26T00:01:00Z'),
      '2026-11-26T23:59:00Z',
      1,
      null,
      { status: 'answered', have: true, daysAgo: 0 },
    ],
    [
      'an interval of 1 asks tomorrow',
      yes('2026-11-25T23:59:00Z'),
      '2026-11-26T00:01:00Z',
      1,
      null,
      { status: 'ask' },
    ],
    [
      'an interval of 90',
      yes('2026-08-30T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      90,
      null,
      { status: 'answered', have: true, daysAgo: 88 },
    ],
    [
      'a bad interval falls back to 7',
      yes('2026-11-19T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      0,
      null,
      { status: 'ask' },
    ],
    [
      'a missing interval falls back to 7',
      yes('2026-11-21T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      null,
      null,
      { status: 'answered', have: true, daysAgo: 5 },
    ],
    [
      'a time ahead of now counts as today',
      yes('2026-11-27T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', have: true, daysAgo: 0 },
    ],
    ['a bad timestamp asks', yes('not a date'), '2026-11-26T12:00:00Z', 7, null, { status: 'ask' }],
    [
      'the household day, not UTC: 23:30 in Auckland, 00:30 an hour later',
      yes('2026-11-25T10:30:00Z'),
      '2026-11-25T11:30:00Z',
      7,
      'Pacific/Auckland',
      { status: 'answered', have: true, daysAgo: 1 },
    ],
    [
      'the same two moments on one UTC day',
      yes('2026-11-25T10:30:00Z'),
      '2026-11-25T11:30:00Z',
      7,
      null,
      { status: 'answered', have: true, daysAgo: 0 },
    ],
    [
      'an unknown zone falls back to UTC',
      yes('2026-11-25T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      'Nowhere/Land',
      { status: 'answered', have: true, daysAgo: 1 },
    ],
  ] as const)('%s', (_name, check, now, days, zone, expected) => {
    expect(stockState(check, new Date(now), days, zone)).toEqual(expected);
  });

  it('accepts a Date for checkedAt', () => {
    const state = stockState(
      { have: true, checkedAt: new Date('2026-11-25T09:00:00Z') },
      new Date('2026-11-26T12:00:00Z'),
      7,
      null,
    );
    expect(state).toEqual({ status: 'answered', have: true, daysAgo: 1 });
  });
});

describe('stockCheckInterval', () => {
  it.each([
    [1, 1],
    [7, 7],
    [90, 90],
    [0, DEFAULT_STOCK_CHECK_DAYS],
    [91, DEFAULT_STOCK_CHECK_DAYS],
    [2.5, DEFAULT_STOCK_CHECK_DAYS],
    [Number.NaN, DEFAULT_STOCK_CHECK_DAYS],
    [null, DEFAULT_STOCK_CHECK_DAYS],
    [undefined, DEFAULT_STOCK_CHECK_DAYS],
  ])('%s gives %s', (input, expected) => {
    expect(stockCheckInterval(input)).toBe(expected);
  });
});

describe('checkedAgo', () => {
  it.each([
    [0, 'checked today'],
    [-1, 'checked today'],
    [1, 'checked yesterday'],
    [3, 'checked 3 days ago'],
    [89, 'checked 89 days ago'],
  ])('%s days: %s', (days, text) => {
    expect(checkedAgo(days)).toBe(text);
  });
});

describe('asksStock', () => {
  it.each([
    ['a pantry item, never answered', 'pantry', null, true],
    ['a pantry item, need it', 'pantry', no('2026-11-25T09:00:00Z'), true],
    ['a whole item, never answered', 'whole', null, false],
    ['a whole item, have it', 'whole', yes('2026-11-25T09:00:00Z'), true],
    ['a whole item, need it', 'whole', no('2026-11-25T09:00:00Z'), false],
    ['a measured item, have it', 'measured', yes('2026-01-01T09:00:00Z'), true],
    ['not sure, never answered', null, null, false],
  ] as const)('%s: %s', (_name, buyAs, check, expected) => {
    expect(asksStock(buyAs, check)).toBe(expected);
  });
});
