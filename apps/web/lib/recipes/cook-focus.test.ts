import { describe, expect, it } from 'vitest';
import { cookFocusUrl, isCookFocus } from './cook-focus';

describe('isCookFocus', () => {
  it.each([
    ['cook=1', true],
    ['cook=0', false],
    ['cook=true', false],
    ['', false],
    ['fix=abc', false],
  ])('%s -> %s', (query, expected) => {
    expect(isCookFocus(new URLSearchParams(query))).toBe(expected);
  });

  it('is false with no params', () => {
    expect(isCookFocus(null)).toBe(false);
  });
});

describe('cookFocusUrl', () => {
  it.each([
    ['/recipes/1', '', '', true, '/recipes/1?cook=1'],
    ['/recipes/1', '?x=2', '#a', true, '/recipes/1?x=2&cook=1#a'],
    ['/recipes/1', '?cook=1', '', true, '/recipes/1?cook=1'],
    ['/recipes/1', '?cook=1', '', false, '/recipes/1'],
    ['/recipes/1', '?cook=1&x=2', '#a', false, '/recipes/1?x=2#a'],
    ['/recipes/1', '', '', false, '/recipes/1'],
  ])('%s %s %s on=%s', (pathname, search, hash, on, expected) => {
    expect(cookFocusUrl({ pathname, search, hash, on })).toBe(expected);
  });
});
