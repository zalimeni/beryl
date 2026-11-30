import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_PATH_PATTERNS, PUBLIC_PATHS, proxyRedirect } from './access';

// The public paths. Adding one needs a deliberate change here, so a new public
// route is never an accident (#282). Everything else stays behind sign-in.
const EXPECTED_PUBLIC_PATHS = ['/sign-in', '/auth/confirm', '/auth/callback'];
const EXPECTED_PUBLIC_PATTERNS = ['^\\/s\\/[^/]+$'];

// Routes that exist for a signed-out visitor on purpose: the sign-in page, the
// two auth routes, and the share page. Each is checked by name.
const PUBLIC_ROUTES = new Set(['/sign-in', '/auth/confirm', '/auth/callback', '/s/[token]']);

const APP_DIR = join(import.meta.dirname, '..', '..', 'app');

/** The URL path of every page and route handler under `app/`. */
function routePaths(dir: string = APP_DIR): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...routePaths(full));
    } else if (/^(page|route)\.(tsx?|jsx?)$/.test(entry.name)) {
      const path = relative(APP_DIR, dir)
        .split(sep)
        // Route groups and parallel slots are not part of the address.
        .filter((part) => part !== '' && !/^\(.*\)$/.test(part) && !part.startsWith('@'))
        .join('/');
      found.push(`/${path}`);
    }
  }
  return found;
}

/** Fill a dynamic segment with a sample, so the path can be requested. */
const sample = (route: string): string =>
  route.replace(/\[\.\.\.[^\]]+\]/g, 'a/b').replace(/\[[^\]]+\]/g, 'sample');

describe('public paths', () => {
  it('are exactly the listed ones', () => {
    expect([...PUBLIC_PATHS]).toEqual(EXPECTED_PUBLIC_PATHS);
    expect(PUBLIC_PATH_PATTERNS.map((pattern) => pattern.source)).toEqual(EXPECTED_PUBLIC_PATTERNS);
  });
});

describe('every route in app/', () => {
  const routes = [...new Set(routePaths())].sort();

  it('includes the routes this test expects to find', () => {
    for (const route of PUBLIC_ROUTES) expect(routes).toContain(route);
    expect(routes).toContain('/recipes/[id]');
  });

  it.each(routes.filter((route) => !PUBLIC_ROUTES.has(route)))(
    '%s sends a signed-out visitor to sign-in',
    (route) => {
      const target = proxyRedirect(sample(route), '', false);
      expect(target?.pathname).toBe('/sign-in');
    },
  );

  it.each([...PUBLIC_ROUTES])('%s is open to a signed-out visitor', (route) => {
    expect(proxyRedirect(sample(route), '', false)).toBeNull();
  });
});
