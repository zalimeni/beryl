import { describe, expect, it } from 'vitest';
import { ALIAS_MAX, aliasToRemember } from './alias';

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
