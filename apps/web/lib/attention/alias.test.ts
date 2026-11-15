import { describe, expect, it } from 'vitest';
import {
  ALIAS_MAX,
  aliasSentence,
  aliasToRemember,
  parseAliasResult,
  withAliasSentence,
} from './alias';

describe('aliasToRemember', () => {
  it.each([
    [true, 'scallion', 'green onion', 'scallion'],
    [true, '  Spring   Onion ', 'green onion', 'spring onion'],
    [false, 'scallion', 'green onion', null],
    [true, null, 'green onion', null],
    [true, '', 'green onion', null],
    [true, '   ', 'green onion', null],
    [true, 'green onion', 'green onion', null],
    [true, 'Green Onion', 'green onion', null],
    [true, 'x'.repeat(ALIAS_MAX), 'y', 'x'.repeat(ALIAS_MAX)],
    [true, 'x'.repeat(ALIAS_MAX + 1), 'y', null],
  ])('remember=%s, item=%j, ingredient=%j gives %j', (remember, item, name, expected) => {
    expect(aliasToRemember(remember, item, name)).toBe(expected);
  });
});

describe('parseAliasResult', () => {
  it.each([
    ['none', 'none'],
    ['added', 'added'],
    ['kept', 'kept'],
    ['taken', 'taken'],
    ['other', 'none'],
    [null, 'none'],
    [3, 'none'],
  ])('%j gives %j', (value, expected) => {
    expect(parseAliasResult(value)).toBe(expected);
  });
});

describe('aliasSentence', () => {
  it.each([
    ['added', 'scallion', 'Remembered “scallion”.'],
    ['kept', 'scallion', '“scallion” was already remembered.'],
    [
      'taken',
      'scallion',
      '“scallion” was not remembered, because it already points to another ingredient.',
    ],
    ['none', 'scallion', ''],
    ['added', null, ''],
    ['taken', null, ''],
  ] as const)('%s with %j gives %j', (result, alias, expected) => {
    expect(aliasSentence(result, alias)).toBe(expected);
  });
});

describe('withAliasSentence', () => {
  it.each([
    ['added', 'scallion', 'Matched to onion. Remembered “scallion”.'],
    ['none', 'scallion', 'Matched to onion.'],
    ['added', null, 'Matched to onion.'],
  ] as const)('%s with %j gives %j', (result, alias, expected) => {
    expect(withAliasSentence('Matched to onion.', result, alias)).toBe(expected);
  });
});
