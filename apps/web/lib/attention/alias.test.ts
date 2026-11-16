import { describe, expect, it } from 'vitest';
import {
  ALIAS_MAX,
  aliasSentence,
  aliasToRemember,
  createdMessage,
  matchedMessage,
  parseAliasResult,
  parseMatchOutcome,
  withAliasSentence,
  wordingToSend,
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

describe('wordingToSend', () => {
  // Unlike aliasToRemember, the ingredient's own name is still sent, so the
  // database can match the other lines with that wording.
  it.each([
    [true, 'sumac', 'sumac'],
    [true, '  Sumac  ', 'sumac'],
    [true, '  Spring   Onion ', 'spring onion'],
    [false, 'sumac', null],
    [true, null, null],
    [true, '   ', null],
    [true, 'x'.repeat(ALIAS_MAX), 'x'.repeat(ALIAS_MAX)],
    [true, 'x'.repeat(ALIAS_MAX + 1), null],
  ])('remember=%s, item=%j gives %j', (remember, item, expected) => {
    expect(wordingToSend(remember, item)).toBe(expected);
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

describe('parseMatchOutcome', () => {
  it.each([
    [
      { alias: 'added', also_matched: 14 },
      { alias: 'added', alsoMatched: 14 },
    ],
    [
      { alias: 'kept', also_matched: 0 },
      { alias: 'kept', alsoMatched: 0 },
    ],
    [{ alias: 'taken' }, { alias: 'taken', alsoMatched: 0 }],
    [
      { alias: 'other', also_matched: 2 },
      { alias: 'none', alsoMatched: 2 },
    ],
    [
      { alias: 'added', also_matched: -1 },
      { alias: 'added', alsoMatched: 0 },
    ],
    [
      { alias: 'added', also_matched: 1.5 },
      { alias: 'added', alsoMatched: 0 },
    ],
    [
      { alias: 'added', also_matched: '3' },
      { alias: 'added', alsoMatched: 0 },
    ],
    ['added', { alias: 'none', alsoMatched: 0 }],
    [null, { alias: 'none', alsoMatched: 0 }],
  ])('%j gives %j', (value, expected) => {
    expect(parseMatchOutcome(value)).toEqual(expected);
  });
});

describe('matchedMessage', () => {
  it.each([
    [0, 'Matched to salt.'],
    [1, 'Matched this and 1 other line to salt.'],
    [14, 'Matched this and 14 other lines to salt.'],
  ])('with %i other lines gives %j', (count, expected) => {
    expect(matchedMessage('salt', count)).toBe(expected);
  });
});

describe('createdMessage', () => {
  it.each([
    [true, 0, 'Added salt and matched the line to it.'],
    [true, 1, 'Added salt and matched this and 1 other line to it.'],
    [true, 14, 'Added salt and matched this and 14 other lines to it.'],
    [false, 0, '“Salt” already exists, so the line was matched to salt.'],
    [false, 1, '“Salt” already exists, so this and 1 other line were matched to salt.'],
    [false, 14, '“Salt” already exists, so this and 14 other lines were matched to salt.'],
  ])('created=%s with %i other lines gives %j', (created, count, expected) => {
    expect(createdMessage('salt', created, 'Salt', count)).toBe(expected);
  });

  it('keeps the wording sentence after it', () => {
    expect(withAliasSentence(matchedMessage('salt', 2), 'added', 'kosher salt')).toBe(
      'Matched this and 2 other lines to salt. Remembered “kosher salt”.',
    );
  });
});
