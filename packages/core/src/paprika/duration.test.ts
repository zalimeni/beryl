import { describe, expect, it } from 'vitest';
import { parseLooseDuration } from './duration';

describe('parseLooseDuration reads', () => {
  it.each([
    // minutes
    ['15 min', 15],
    ['15 mins', 15],
    ['15 minutes', 15],
    ['15 minute', 15],
    ['15m', 15],
    ['15 m', 15],
    ['  15   MIN  ', 15],
    ['15 mins.', 15],
    // hours
    ['1 hr', 60],
    ['1 hrs', 60],
    ['1 hour', 60],
    ['2 hours', 120],
    ['2h', 120],
    ['1HR', 60],
    // both
    ['1 hr 20 mins', 80],
    ['1 hour 20 minutes', 80],
    ['1 hour and 20 minutes', 80],
    ['1 hr, 20 min', 80],
    ['1h20m', 80],
    ['1h 5m', 65],
    ['2 hours & 15 mins', 135],
    ['1 hr + 30 min', 90],
    // days
    ['1 day', 1440],
    ['1 day 2 hours', 1560],
    ['7 days', 10_080],
    // decimals and fractions
    ['1.5 hours', 90],
    ['1,5 hours', 90],
    ['1 1/2 hours', 90],
    ['1/2 hour', 30],
    ['1½ hours', 90],
    ['½ hour', 30],
    ['¾ hour', 45],
    ['0.5 hr', 30],
    ['2.5 min', 3],
    // ranges take the larger end
    ['30-40 minutes', 40],
    ['30 – 40 minutes', 40],
    ['1 to 2 hours', 120],
    ['1-1.5 hr', 90],
    // soft words
    ['about 20 minutes', 20],
    ['approx. 1 hour', 60],
    ['approximately 45 min', 45],
    ['around 10 mins', 10],
    ['~30 min', 30],
    ['an hour', 60],
    ['a minute', 1],
    // ISO form
    ['PT20M', 20],
    ['PT1H30M', 90],
    ['pt45m', 45],
    ['P1D', 1440],
    // plain numbers mean minutes
    ['20', 20],
    ['20.4', 20],
    ['20,6', 21],
    [20, 20],
    [20.6, 21],
    [0, 0],
    ['0', 0],
    ['0 min', 0],
    [10_080, 10_080],
    // markup and hidden characters are removed first
    ['<b>15 min</b>', 15],
    ['15​ min', 15],
    ['15 min', 15],
  ])('%j as %d minutes', (input, expected) => {
    expect(parseLooseDuration(input)).toBe(expected);
  });
});

describe('parseLooseDuration rejects', () => {
  it.each([
    '',
    '   ',
    'overnight',
    'a while',
    'until done',
    'a few minutes',
    'half an hour',
    '2 and a half hours',
    '15 minutes prep',
    'prep 15 min',
    '15 widgets',
    '15 seconds',
    'min',
    'hour',
    '-5',
    '-5 min',
    '1:30',
    '1 hr 20',
    '20 min 1 hr',
    '1 hr 1 hr',
    '30 min - 1 hr',
    '8 days',
    '10081',
    '99999 min',
    'P',
    'PT',
    'P1M',
    '1/0 hour',
    'x'.repeat(500),
    `${'1 '.repeat(200)}min`,
  ])('%j', (input) => {
    expect(parseLooseDuration(input)).toBeNull();
  });

  it.each([
    null,
    undefined,
    true,
    false,
    {},
    [],
    ['5 min'],
    Number.NaN,
    Number.POSITIVE_INFINITY,
    -1,
    10_081,
  ])('a value that is not a usable time: %j', (input) => {
    expect(parseLooseDuration(input)).toBeNull();
  });
});
