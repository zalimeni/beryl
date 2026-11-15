import { describe, expect, it } from 'vitest';
import { activeMinutesFrom, parseIsoDuration } from './duration';

describe('parseIsoDuration', () => {
  it.each([
    ['PT15M', 15],
    ['PT1H', 60],
    ['PT1H30M', 90],
    ['P1D', 1440],
    ['P1DT2H30M', 1590],
    ['P1W', 10_080],
    ['PT90M', 90],
    ['PT0M', 0],
    ['pt20m', 20],
    ['  PT5M  ', 5],
    ['PT1.5H', 90],
    ['PT1,5H', 90],
    ['PT30S', 1],
    ['PT10S', 0],
    ['PT2H0M', 120],
    ['PT10080M', 10_080],
  ])('reads %j as %d minutes', (input, expected) => {
    expect(parseIsoDuration(input)).toBe(expected);
  });

  it.each([
    '',
    'P',
    'PT',
    'P1DT',
    '15',
    '15 minutes',
    'PT-5M',
    'P1Y',
    'P1M',
    'P1Y2M',
    'PT15X',
    'T15M',
    'PT1H30',
    'PT10081M',
    'P8D',
    'PTM',
    'PT1M1H',
  ])('rejects %j', (input) => {
    expect(parseIsoDuration(input)).toBeNull();
  });

  it.each([undefined, null, 15, {}, ['PT5M']])('rejects non-string %j', (input) => {
    expect(parseIsoDuration(input)).toBeNull();
  });
});

describe('activeMinutesFrom', () => {
  it('adds prep and cook time', () => {
    expect(activeMinutesFrom({ prep: 'PT10M', cook: 'PT25M', total: 'PT35M' })).toEqual({
      activeMinutes: 35,
      warnings: [],
    });
  });

  it('adds prep and cook even when the total is larger', () => {
    expect(activeMinutesFrom({ prep: 'PT10M', cook: 'PT20M', total: 'PT3H' }).activeMinutes).toBe(
      30,
    );
  });

  it('uses prep alone or cook alone', () => {
    expect(activeMinutesFrom({ prep: 'PT10M' }).activeMinutes).toBe(10);
    expect(activeMinutesFrom({ cook: 'PT45M', total: 'PT1H' }).activeMinutes).toBe(45);
  });

  it('uses the total when it is the only time, and says so', () => {
    const result = activeMinutesFrom({ total: 'PT1H5M' });
    expect(result.activeMinutes).toBe(65);
    expect(result.warnings).toEqual(['Only a total time was found. It is used as active time.']);
  });

  it('counts a zero time as missing', () => {
    expect(activeMinutesFrom({ prep: 'PT0M', cook: 'PT10M' })).toEqual({
      activeMinutes: 10,
      warnings: [],
    });
    expect(activeMinutesFrom({ prep: 'PT0M', cook: 'PT0M', total: 'PT20M' }).activeMinutes).toBe(
      20,
    );
  });

  it('warns when there are no times', () => {
    expect(activeMinutesFrom({})).toEqual({
      activeMinutes: null,
      warnings: ['No times found on the page.'],
    });
    expect(activeMinutesFrom({ prep: 'PT0M', cook: 'PT0M' }).warnings).toEqual([
      'No times found on the page.',
    ]);
  });

  it('warns when a time cannot be read', () => {
    expect(activeMinutesFrom({ prep: '15 minutes', total: 'PT-5M' })).toEqual({
      activeMinutes: null,
      warnings: ['A time on the page could not be read.'],
    });
    expect(activeMinutesFrom({ prep: 'soon', cook: 'PT10M' })).toEqual({
      activeMinutes: 10,
      warnings: ['A time on the page could not be read.'],
    });
  });

  it('rejects a sum over 7 days', () => {
    const result = activeMinutesFrom({ prep: 'P5D', cook: 'P5D' });
    expect(result.activeMinutes).toBeNull();
    expect(result.warnings).toEqual(['The times on the page are too long.']);
  });
});
