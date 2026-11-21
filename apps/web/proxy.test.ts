import { describe, expect, it } from 'vitest';
import { config } from './proxy';

// Next turns the matcher into a regular expression over the request path. The
// pattern is a plain regular expression group after the leading slash, so the
// same text works here.
const matcher = new RegExp(`^${config.matcher[0]}$`);
const runs = (path: string) => matcher.test(path);

describe('proxy matcher', () => {
  it('has one pattern', () => {
    expect(config.matcher).toHaveLength(1);
  });

  it.each([
    '/',
    '/recipes',
    '/recipes/abc/edit',
    '/import',
    '/attention',
    '/settings/appearance',
    '/sign-in',
    '/auth/callback',
    // Names that only start like a skipped path still need a session check.
    '/icons',
    '/iconography',
    '/apple-iconic',
    // These routes no longer exist, so they get the session check too.
    '/icon',
    '/apple-icon',
    '/manifest',
  ])('runs for the page %s', (path) => {
    expect(runs(path)).toBe(true);
  });

  it.each([
    '/_next/static/chunks/main.js',
    '/_next/image',
    '/favicon.ico',
    '/logo.svg',
    '/photo.png',
    '/photo.webp',
    '/robots.txt',
    '/fonts/body.woff2',
  ])('skips the static file %s', (path) => {
    expect(runs(path)).toBe(false);
  });

  it.each(['/manifest.webmanifest', '/pwa-icons/icon-192.png'])(
    'skips the install file %s, which a browser fetches with no cookies',
    (path) => {
      expect(runs(path)).toBe(false);
    },
  );
});
