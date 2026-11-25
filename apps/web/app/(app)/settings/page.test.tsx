import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MemberRole } from '../../../lib/auth/access';

// The sign-out action and the role lookup need the server. Markup tests never
// run them. `lookup` decides how the role check answers.
const lookup = vi.hoisted(() => ({
  answer: new Promise<never>(() => {}) as Promise<unknown>,
}));
vi.mock('../../auth/actions', () => ({ signOut: vi.fn() }));
vi.mock('../../../lib/auth/session', () => ({ requireRole: vi.fn(() => lookup.answer) }));

import SettingsPage from './page';

/** The More page as the first paint draws it: the role check has not answered. */
function firstPaint(): string {
  lookup.answer = new Promise<never>(() => {});
  return renderToStaticMarkup(<SettingsPage />);
}

/** The More page once the role check has answered, drawn to the end. */
async function settled(role: MemberRole): Promise<string> {
  lookup.answer = Promise.resolve({
    kind: 'member',
    userId: 'u',
    role,
    displayName: 'Sam',
  });
  const { prerender } = await import('react-dom/static');
  const { prelude } = await prerender(<SettingsPage />);
  return await new Response(prelude).text();
}

const ALWAYS = ['/settings/appearance', '/settings/about', '/settings/account'];
const ROLE_ONLY: Readonly<Record<MemberRole, string[]>> = {
  admin: ['/settings/members', '/settings/devices', '/settings/household', '/settings/preferences'],
  editor: ['/settings/devices', '/settings/household', '/settings/preferences'],
};
const ALL_ROLE_ROWS = [
  '/settings/members',
  '/settings/devices',
  '/settings/household',
  '/settings/preferences',
];

describe('the More page, first paint', () => {
  it.each(ALWAYS)('has the row for %s before any role check answers', (href) => {
    expect(firstPaint()).toContain(`href="${href}"`);
  });

  it('has the Sign out button before any role check answers', () => {
    expect(firstPaint()).toMatch(/<button[^>]*type="submit"[^>]*>Sign out<\/button>/);
  });

  it.each(ALL_ROLE_ROWS)('does not show %s before the role is known', (href) => {
    expect(firstPaint()).not.toContain(`href="${href}"`);
  });

  it('keeps the same order: the fixed rows, then Sign out', () => {
    const markup = firstPaint();
    const order = [...ALWAYS, 'Sign out'].map((text) => markup.indexOf(text));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((index) => index >= 0)).toBe(true);
  });
});

describe('the More page, once the role is known', () => {
  it.each(Object.entries(ROLE_ONLY))('%s sees the right rows', async (role, expected) => {
    const markup = await settled(role as MemberRole);
    for (const href of [...ALWAYS, ...expected]) expect(markup).toContain(`href="${href}"`);
    for (const href of ALL_ROLE_ROWS.filter((row) => !expected.includes(row))) {
      expect(markup).not.toContain(`href="${href}"`);
    }
    expect(markup).toContain('Signed in as Sam.');
  });
});
