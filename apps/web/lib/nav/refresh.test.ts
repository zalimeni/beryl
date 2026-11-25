import { describe, expect, it } from 'vitest';
import { isFormRoute, REFRESH_MIN_INTERVAL_MS, shouldRefresh } from './refresh';

describe('isFormRoute', () => {
  it.each([
    '/recipes/new',
    '/recipes/0b9e6b70-8d3f-4a43-9a53-2a8f0b6f3c11/edit',
    '/import',
    '/recipes/to-fix',
    '/import/',
    '/settings/household',
    '/settings/preferences',
    '/settings/members',
    '/settings/account',
    '/settings/appearance',
  ])('skips %s, which holds a form', (path) => {
    expect(isFormRoute(path)).toBe(true);
  });

  it.each([
    '/',
    '/plan',
    '/groceries',
    '/recipes',
    '/recipes/0b9e6b70-8d3f-4a43-9a53-2a8f0b6f3c11',
    '/settings',
    '/settings/',
    '/recipesx/new',
  ])('allows %s', (path) => {
    expect(isFormRoute(path)).toBe(false);
  });
});

describe('shouldRefresh', () => {
  const base = { pathname: '/recipes', now: 1_000_000 };

  it('refreshes the first time', () => {
    expect(shouldRefresh({ ...base, lastRefreshAt: null })).toBe(true);
  });

  it('waits out the interval', () => {
    const last = base.now - (REFRESH_MIN_INTERVAL_MS - 1);
    expect(shouldRefresh({ ...base, lastRefreshAt: last })).toBe(false);
  });

  it('refreshes once the interval has passed', () => {
    expect(shouldRefresh({ ...base, lastRefreshAt: base.now - REFRESH_MIN_INTERVAL_MS })).toBe(
      true,
    );
    expect(shouldRefresh({ ...base, lastRefreshAt: base.now - 10 * REFRESH_MIN_INTERVAL_MS })).toBe(
      true,
    );
  });

  it('is at most once every 30 seconds', () => {
    expect(REFRESH_MIN_INTERVAL_MS).toBe(30_000);
  });

  it('treats a clock that went backwards as too soon', () => {
    expect(shouldRefresh({ ...base, lastRefreshAt: base.now + 5_000 })).toBe(false);
  });

  it('never refreshes on a form page, whatever the time', () => {
    for (const pathname of ['/import', '/recipes/new', '/settings/household']) {
      expect(shouldRefresh({ pathname, now: base.now, lastRefreshAt: null })).toBe(false);
      expect(shouldRefresh({ pathname, now: base.now, lastRefreshAt: 0 })).toBe(false);
    }
  });

  it('accepts a shorter interval', () => {
    expect(shouldRefresh({ ...base, lastRefreshAt: base.now - 1_000, minIntervalMs: 500 })).toBe(
      true,
    );
  });
});
