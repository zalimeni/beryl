import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isFormRoute } from './refresh';

// A form page must not be drawn from the client cache: it could reopen with
// old values, and a save would write them over a newer change (#533). Each one
// exports `unstable_dynamicStaleTime = 0`.

const APP = join(__dirname, '../../app/(app)');

const FORM_PAGES = [
  '/groceries/review',
  '/import',
  '/recipes/[id]/edit',
  '/recipes/new',
  '/recipes/to-fix',
  '/settings/about',
  '/settings/account',
  '/settings/appearance',
  '/settings/connector',
  '/settings/devices',
  '/settings/feedback',
  '/settings/household',
  '/settings/ingredients',
  '/settings/members',
  '/settings/preferences',
];

// The review ticks lines, and may still be refreshed on return to the app.
const TICKED_ONLY = ['/groceries/review'];

/** The pages behind the four tabs. These are the ones the cache is for. */
const TAB_PAGES = ['/plan', '/recipes', '/groceries', '/settings'];

const pages = readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('page.tsx') && !file.startsWith('@'))
  .map((file) => {
    const folder = relative(APP, join(APP, file, '..'));
    return { route: `/${folder}`, source: readFileSync(join(APP, file), 'utf8') };
  });

const uncached = pages
  .filter(({ source }) => /^export const unstable_dynamicStaleTime = 0;$/m.test(source))
  .map(({ route }) => route)
  .sort();

describe('form pages and the client cache', () => {
  it('turns the cache off on exactly the listed pages', () => {
    expect(uncached).toEqual([...FORM_PAGES].sort());
  });

  it('lists every page that the return refresh treats as a form', () => {
    const forms = pages.map(({ route }) => route).filter((route) => isFormRoute(route));
    expect([...forms, ...TICKED_ONLY].sort()).toEqual([...FORM_PAGES].sort());
  });

  it.each(TAB_PAGES)('keeps the cache on for the tab page %s', (route) => {
    expect(pages.map((page) => page.route)).toContain(route);
    expect(uncached).not.toContain(route);
  });
});
