import { describe, expect, it } from 'vitest';
import { scrollKey, scrollTarget } from './scroll';

describe('scrollKey', () => {
  it.each([
    ['/recipes', '', '/recipes'],
    ['/recipes', '?q=pie', '/recipes?q=pie'],
    ['/groceries', '', '/groceries'],
    ['/groceries/pantry', '', '/groceries/pantry'],
    ['/settings', '', '/settings'],
    ['/plan', '', null],
    ['/recipes/abc', '', null],
    ['/recipes/to-fix', '', null],
    ['/import', '', null],
  ])('%s%s gives %j', (pathname, search, key) => {
    expect(scrollKey(pathname, search)).toBe(key);
  });
});

describe('scrollTarget', () => {
  const positions = new Map([
    ['/recipes', 640],
    ['/groceries', 0],
  ]);

  it.each([
    ['a page seen before', '/recipes', '', '', 640],
    ['another search', '/recipes', '?q=pie', '', null],
    ['a link to a place on the page', '/recipes', '', '#top', null],
    ['a page left at the top', '/groceries', '', '', null],
    ['a page not seen', '/settings', '', '', null],
    ['a page that keeps none', '/plan', '', '', null],
  ])('for %s gives %j', (_name, pathname, search, hash, expected) => {
    expect(scrollTarget(positions, { pathname, search, hash })).toBe(expected);
  });
});
