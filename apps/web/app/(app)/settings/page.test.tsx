import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The sign-out action needs the server. A markup test never runs it. The
// page must not look up the role, so the session module is not mocked: any
// import of it that reached the network would fail the test.
vi.mock('../../auth/actions', () => ({ signOut: vi.fn() }));

import SettingsPage from './page';

const markup = renderToStaticMarkup(<SettingsPage />);

const ORDER = [
  'Household',
  '/settings/members',
  '/settings/household',
  '/settings/preferences',
  'Catalog',
  '/settings/ingredients',
  '/settings/recipe-pictures',
  'Devices',
  '/settings/devices',
  'App',
  '/settings/appearance',
  '/settings/about',
  '/settings/feedback',
  'Account',
  '/settings/account',
  'Sign out',
];

describe('the More page', () => {
  it('is a plain synchronous render, so it draws at once', () => {
    expect(typeof markup).toBe('string');
  });

  it.each(ORDER.map((text, index) => [text, index] as const))(
    '%s comes after the item before it',
    (text, index) => {
      const at = markup.indexOf(text.startsWith('/') ? `href="${text}"` : `>${text}<`);
      expect(at).toBeGreaterThanOrEqual(0);
      if (index === 0) return;
      const before = ORDER[index - 1]!;
      const beforeAt = markup.indexOf(before.startsWith('/') ? `href="${before}"` : `>${before}<`);
      expect(at).toBeGreaterThan(beforeAt);
    },
  );

  it('has the Sign out button as a form button, last on the page', () => {
    expect(markup).toMatch(/<form[^>]*>.*<button[^>]*type="submit"[^>]*>Sign out<\/button>/s);
    expect(markup.lastIndexOf('href=')).toBeLessThan(markup.indexOf('Sign out'));
  });

  it('puts Sign out in a wrapper with its own spacing', () => {
    expect(markup).toContain('class="more-sign-out"');
  });
});
