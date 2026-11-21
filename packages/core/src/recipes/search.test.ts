import { describe, expect, it } from 'vitest';
import { escapeLikePattern, searchPatterns, tagArrayElement } from './search';

describe('searchPatterns', () => {
  it.each([
    ['', []],
    ['  leek  ', ['%leek%']],
    ['leek potato', ['%leek%', '%potato%']],
    ['50%_off', ['%50\\%\\_off%']],
    ['a*b', ['%ab%']],
    ['*', []],
    ['**chicken', ['%chicken%']],
    ['* leek', ['%leek%']],
    ['a b c d e f g', ['%a%', '%b%', '%c%', '%d%', '%e%']],
  ])('%j gives %j', (q, expected) => {
    expect(searchPatterns(q)).toEqual(expected);
  });
});

describe('escapeLikePattern and tagArrayElement', () => {
  it.each([
    [escapeLikePattern('a\\b'), 'a\\\\b'],
    [escapeLikePattern('a*b'), 'ab'],
    [escapeLikePattern('*'), ''],
    [escapeLikePattern('**chicken'), 'chicken'],
    [tagArrayElement('null'), '"null"'],
    [tagArrayElement('say "hi"'), '"say \\"hi\\""'],
  ])('%j is %j', (actual, expected) => {
    expect(actual).toBe(expected);
  });
});
