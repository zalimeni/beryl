import { describe, expect, it } from 'vitest';
import {
  asksStock,
  checkedAgo,
  DEFAULT_STOCK_CHECK_DAYS,
  stockCheckInterval,
  stockState,
  estimate,
  isStockExempt,
  shouldPreTick,
  stockView,
  uses,
  type StockInputs,
} from './stock-check';

const yes = (checkedAt: string) => ({ level: 'some' as const, checkedAt });
const no = (checkedAt: string) => ({ level: 'out' as const, checkedAt });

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
      { status: 'answered', level: 'some', daysAgo: 0 },
    ],
    [
      'answered yesterday, kept (the issue example)',
      yes('2026-11-25T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', level: 'some', daysAgo: 1 },
    ],
    [
      'need it is kept too',
      no('2026-11-23T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', level: 'out', daysAgo: 3 },
    ],
    [
      'day 6 of 7 is kept',
      yes('2026-11-20T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', level: 'some', daysAgo: 6 },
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
      { status: 'answered', level: 'some', daysAgo: 0 },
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
      { status: 'answered', level: 'some', daysAgo: 88 },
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
      { status: 'answered', level: 'some', daysAgo: 5 },
    ],
    [
      'a time ahead of now counts as today',
      yes('2026-11-27T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      null,
      { status: 'answered', level: 'some', daysAgo: 0 },
    ],
    ['a bad timestamp asks', yes('not a date'), '2026-11-26T12:00:00Z', 7, null, { status: 'ask' }],
    [
      'the household day, not UTC: 23:30 in Auckland, 00:30 an hour later',
      yes('2026-11-25T10:30:00Z'),
      '2026-11-25T11:30:00Z',
      7,
      'Pacific/Auckland',
      { status: 'answered', level: 'some', daysAgo: 1 },
    ],
    [
      'the same two moments on one UTC day',
      yes('2026-11-25T10:30:00Z'),
      '2026-11-25T11:30:00Z',
      7,
      null,
      { status: 'answered', level: 'some', daysAgo: 0 },
    ],
    [
      'an unknown zone falls back to UTC',
      yes('2026-11-25T09:00:00Z'),
      '2026-11-26T12:00:00Z',
      7,
      'Nowhere/Land',
      { status: 'answered', level: 'some', daysAgo: 1 },
    ],
  ] as const)('%s', (_name, check, now, days, zone, expected) => {
    expect(stockState(check, new Date(now), days, zone)).toEqual(expected);
  });

  it('accepts a Date for checkedAt', () => {
    const state = stockState(
      { level: 'some', checkedAt: new Date('2026-11-25T09:00:00Z') },
      new Date('2026-11-26T12:00:00Z'),
      7,
      null,
    );
    expect(state).toEqual({ status: 'answered', level: 'some', daysAgo: 1 });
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
    ['a whole item, need it', 'whole', no('2026-11-25T09:00:00Z'), true],
    ['a measured item, have it', 'measured', yes('2026-01-01T09:00:00Z'), true],
    ['not sure, never answered', null, null, false],
  ] as const)('%s: %s', (_name, buyAs, check, expected) => {
    expect(asksStock(buyAs, check)).toBe(expected);
  });
});

describe('isStockExempt and asksStock', () => {
  it.each([
    ['salt', true],
    ['Sea Salt', true],
    ['water', true],
    ['ice', true],
    ['salted butter', false],
    ['coconut water', false],
    [null, false],
  ])('%s: %s', (name, expected) => {
    expect(isStockExempt(name)).toBe(expected);
  });

  it('never asks about salt, even a pantry item', () => {
    expect(asksStock('pantry', null, 'salt')).toBe(false);
  });
});

describe('uses', () => {
  const pantry = (quantity: number | null, unit: string | null) => ({
    quantity,
    unit,
    buyAs: 'pantry' as const,
  });
  it.each([
    ['a pinch at x1', pantry(1, 'pinch'), 1, 1],
    ['a quarter tsp at x1', pantry(0.25, 'tsp'), 1, 0.5],
    ['1 tsp at x1', pantry(1, 'tsp'), 1, 0.5],
    ['1 tsp at x2', pantry(1, 'tsp'), 2, 1],
    ['2 tsp at x1', pantry(2, 'tsp'), 1, 1],
    ['2 tbsp at x1', pantry(2, 'tbsp'), 1, 1],
    ['3 tbsp at x1', pantry(3, 'tbsp'), 1, 2],
    ['3 tbsp at x2', pantry(3, 'tbsp'), 2, 4],
    ['no amount', pantry(null, null), 1, 1],
    ['no amount at x3', pantry(null, null), 3, 3],
    ['a can', pantry(1, 'can'), 1, 3],
    ['two jars at x2', pantry(2, 'jar'), 2, 12],
    ['250 g', { quantity: 250, unit: 'g', buyAs: 'whole' as const }, 1, 2],
    ['249 g', { quantity: 249, unit: 'g', buyAs: 'whole' as const }, 1, 1],
    ['1 lb', { quantity: 1, unit: 'lb', buyAs: 'whole' as const }, 1, 2],
    ['250 ml', { quantity: 250, unit: 'ml', buyAs: 'measured' as const }, 1, 2],
    ['1 cup', { quantity: 1, unit: 'cup', buyAs: 'measured' as const }, 1, 2],
    ['half a cup', { quantity: 0.5, unit: 'cup', buyAs: 'measured' as const }, 1, 1],
    ['3 cloves', { quantity: 3, unit: 'clove', buyAs: 'whole' as const }, 1, 1],
    ['half batch', pantry(null, null), 0.5, 0.5],
  ])('%s', (_n, line, batch, expected) => {
    expect(uses(line, batch)).toBe(expected);
  });

  it('counts a can as one level for a fast or slow item', () => {
    expect(uses(pantry(1, 'can'), 1, 'fast')).toBe(2);
    expect(uses(pantry(1, 'can'), 1, 'slow')).toBe(5);
  });

  it('never counts salt', () => {
    expect(uses(pantry(1, 'tsp'), 1, 'normal', 'salt')).toBe(0);
    expect(uses(pantry(null, null), 4, 'normal', 'water')).toBe(0);
  });
});

describe('estimate', () => {
  it.each([
    ['no cooks', 'some', [], 'normal', 'some'],
    ['two uses is not yet a level', 'some', [1, 1], 'normal', 'some'],
    ['three cooks lower some to low (the issue example)', 'some', [1, 1, 1], 'normal', 'low'],
    ['six uses', 'some', [1, 1, 1, 1, 1, 1], 'normal', 'out'],
    ['plenty after three', 'plenty', [1, 1, 1], 'normal', 'some'],
    ['never below out', 'out', [1, 1, 1, 1, 1, 1, 1], 'normal', 'out'],
    ['fast: two uses a level', 'some', [1, 1], 'fast', 'low'],
    ['slow: four uses is not a level', 'some', [1, 1, 1, 1], 'slow', 'some'],
    ['slow: five uses is', 'some', [1, 1, 1, 1, 1], 'slow', 'low'],
    ['half uses add up', 'some', [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 'normal', 'low'],
    ['a batch of x3 is three uses', 'some', [3], 'normal', 'low'],
    ['salt uses of 0 change nothing', 'some', [0, 0, 0, 0], 'normal', 'some'],
  ] as const)('%s', (_n, level, cooks, lasts, expected) => {
    expect(estimate(level, cooks, lasts)).toBe(expected);
  });
});

describe('shouldPreTick', () => {
  it.each([
    ['smart, low', 'low', 'smart', true],
    ['smart, out', 'out', 'smart', true],
    ['smart, some', 'some', 'smart', false],
    ['smart, none', null, 'smart', false],
    ['never, out', 'out', 'never', false],
    ['always, out', 'out', 'always', false],
  ] as const)('%s', (_n, level, mode, expected) => {
    expect(shouldPreTick(level, mode)).toBe(expected);
  });
});

describe('stockView', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const inputs = (over: Partial<StockInputs>): StockInputs => ({
    mode: 'smart',
    intervalDays: 7,
    timeZone: null,
    checks: {},
    lasts: {},
    uses: {},
    ...over,
  });
  const g = { name: 'cumin', buyAs: 'pantry' as const };
  const some = { level: 'some' as const, checkedAt: '2026-11-27T09:00:00Z' };

  it('asks with nothing selected when never answered', () => {
    const v = stockView(g, 'c', inputs({}), now);
    expect(v).toMatchObject({ asks: true, selected: null, tick: undefined, level: null });
  });

  it('keeps a recent Have it selected and unticked', () => {
    const v = stockView(g, 'c', inputs({ checks: { c: some } }), now);
    expect(v).toMatchObject({ selected: 'have', tick: false, probablyLow: false });
  });

  it('pre-ticks after three cooks, with nothing selected (the issue example)', () => {
    const v = stockView(g, 'c', inputs({ checks: { c: some }, uses: { c: [1, 1, 1] } }), now);
    expect(v).toMatchObject({ level: 'low', probablyLow: true, tick: true, selected: null });
  });

  it('two cooks do not pre-tick', () => {
    const v = stockView(g, 'c', inputs({ checks: { c: some }, uses: { c: [1, 1] } }), now);
    expect(v).toMatchObject({ probablyLow: false, tick: false });
  });

  it('a slow item needs more cooks', () => {
    const v = stockView(
      g,
      'c',
      inputs({ checks: { c: some }, uses: { c: [1, 1, 1] }, lasts: { c: 'slow' } }),
      now,
    );
    expect(v.tick).toBe(false);
  });

  it('Need it stays ticked and selected', () => {
    const v = stockView(g, 'c', inputs({ checks: { c: { ...some, level: 'out' } } }), now);
    expect(v).toMatchObject({ selected: 'need', tick: true, probablyLow: false });
  });

  it('asks again when the answer is old, with nothing selected or ticked', () => {
    const old = { level: 'some' as const, checkedAt: '2026-11-01T09:00:00Z' };
    const v = stockView(g, 'c', inputs({ checks: { c: old } }), now);
    expect(v).toMatchObject({ asks: true, selected: null, tick: undefined });
  });

  it('never ask: no question, no tick', () => {
    const v = stockView(
      g,
      'c',
      inputs({ mode: 'never', checks: { c: some }, uses: { c: [1, 1, 1] } }),
      now,
    );
    expect(v).toMatchObject({ asks: false, tick: undefined });
  });

  it('always ask: asks, nothing selected, no tick', () => {
    const v = stockView(
      g,
      'c',
      inputs({ mode: 'always', checks: { c: some }, uses: { c: [1, 1, 1] } }),
      now,
    );
    expect(v).toMatchObject({ asks: true, selected: null, tick: undefined });
  });

  it('salt is never asked about, whatever the mode', () => {
    const salt = { name: 'salt', buyAs: 'pantry' as const };
    expect(stockView(salt, 'c', inputs({ checks: { c: some } }), now).asks).toBe(false);
  });
});
