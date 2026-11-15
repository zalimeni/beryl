import { describe, expect, it } from 'vitest';
import { currentLink } from './current';

const HREFS = [
  '/',
  '/recipes',
  '/attention',
  '/settings',
  '/settings/members',
  '/settings/account',
] as const;

describe('currentLink', () => {
  it.each([
    ['/', 0, 'page'],
    ['/recipes', 1, 'page'],
    ['/attention', 2, 'page'],
    ['/settings', 3, 'page'],
    ['/settings/members', 4, 'page'],
    ['/settings/account', 5, 'page'],
    ['/recipes/', 1, 'page'],
  ] as const)('%s marks link %i as %s', (path, index, state) => {
    expect(currentLink(path, HREFS)).toEqual({ index, state });
  });

  it.each([
    ['/recipes/abc', 1],
    ['/recipes/abc/edit', 1],
    ['/settings/household', 3],
    ['/settings/preferences', 3],
    ['/attention/anything', 2],
  ])('%s marks its section link %i as true', (path, index) => {
    expect(currentLink(path, HREFS)).toEqual({ index, state: 'true' });
  });

  it.each([['/sign-in'], ['/no-access'], ['/recipesx'], ['/settingsx/members'], ['']])(
    '%j marks nothing',
    (path) => {
      expect(currentLink(path, HREFS)).toBeNull();
    },
  );

  it('never treats the home link as a parent', () => {
    expect(currentLink('/anything', ['/'])).toBeNull();
  });

  it('prefers the longest parent', () => {
    expect(currentLink('/settings/members/x', HREFS)).toEqual({ index: 4, state: 'true' });
  });

  it('marks only one link', () => {
    const hrefs = ['/a', '/a/b'];
    expect(currentLink('/a/b', hrefs)).toEqual({ index: 1, state: 'page' });
  });
});
