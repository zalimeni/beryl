import { describe, expect, it } from 'vitest';
import {
  decideAccess,
  isMemberRole,
  isPublicPath,
  landingPath,
  MEMBER_ROLES,
  proxyRedirect,
  safeNextPath,
  type MemberRole,
  type Viewer,
} from './access';

const member = (role: MemberRole): Viewer => ({
  kind: 'member',
  userId: 'user-1',
  role,
  displayName: null,
});

describe('landingPath', () => {
  it.each([
    ['admin', '/recipes'],
    ['editor', '/recipes'],
    ['groceries', '/groceries'],
  ] as const)('sends %s to %s', (role, path) => {
    expect(landingPath(role)).toBe(path);
  });

  it('gives every role a landing page that the role may open', () => {
    for (const role of MEMBER_ROLES) {
      expect(decideAccess(member(role), MEMBER_ROLES)).toEqual({ kind: 'allow' });
      expect(landingPath(role)).not.toBe('/');
    }
  });
});

describe('isMemberRole', () => {
  it.each(MEMBER_ROLES)('accepts %s', (role) => {
    expect(isMemberRole(role)).toBe(true);
  });

  it.each(['', 'Admin', 'owner', null, undefined, 1])('rejects %j', (value) => {
    expect(isMemberRole(value)).toBe(false);
  });
});

describe('decideAccess', () => {
  const adminOnly = ['admin'] as const;
  const editors = ['admin', 'editor'] as const;

  it.each([
    ['signed out', { kind: 'signed-out' } as Viewer, editors, { kind: 'redirect', to: '/sign-in' }],
    [
      'non-member',
      { kind: 'non-member', userId: 'user-1' } as Viewer,
      editors,
      { kind: 'redirect', to: '/no-access' },
    ],
    ['admin on admin page', member('admin'), adminOnly, { kind: 'allow' }],
    ['editor on admin page', member('editor'), adminOnly, { kind: 'redirect', to: '/' }],
    ['groceries on admin page', member('groceries'), adminOnly, { kind: 'redirect', to: '/' }],
    ['editor on editor page', member('editor'), editors, { kind: 'allow' }],
    ['groceries on editor page', member('groceries'), editors, { kind: 'redirect', to: '/' }],
    ['groceries on any-member page', member('groceries'), MEMBER_ROLES, { kind: 'allow' }],
  ] as const)('%s', (_name, viewer, allowed, expected) => {
    expect(decideAccess(viewer, allowed)).toEqual(expected);
  });

  it('never redirects a member to a page that rejects them again', () => {
    for (const role of MEMBER_ROLES) {
      const decision = decideAccess(member(role), []);
      expect(decision).toEqual({ kind: 'redirect', to: '/' });
      expect(decideAccess(member(role), MEMBER_ROLES)).toEqual({ kind: 'allow' });
    }
  });
});

describe('isPublicPath', () => {
  it.each([
    ['/sign-in', true],
    ['/sign-in/', true],
    ['/auth/confirm', true],
    ['/auth/callback', true],
    ['/', false],
    ['/no-access', false],
    ['/settings/members', false],
    ['/sign-in-admin', false],
    ['/auth/confirmed', false],
    ['/auth/callbacks', false],
    ['/settings/account', false],
  ])('%s -> %s', (path, expected) => {
    expect(isPublicPath(path)).toBe(expected);
  });
});

describe('proxyRedirect', () => {
  it.each([
    ['/', '', false, { pathname: '/sign-in', search: '' }],
    [
      '/settings/members',
      '',
      false,
      { pathname: '/sign-in', search: '?next=%2Fsettings%2Fmembers' },
    ],
    ['/no-access', '?a=1', false, { pathname: '/sign-in', search: '?next=%2Fno-access%3Fa%3D1' }],
    ['/sign-in', '', false, null],
    ['/auth/confirm', '?token_hash=x', false, null],
    ['/auth/callback', '?code=x', false, null],
    ['/auth/callback', '?code=x', true, null],
    ['/sign-in', '', true, { pathname: '/', search: '' }],
    ['/', '', true, null],
    ['/settings/members', '', true, null],
    ['/auth/confirm', '', true, null],
  ] as const)('%s%s signedIn=%s', (pathname, search, signedIn, expected) => {
    expect(proxyRedirect(pathname, search, signedIn)).toEqual(expected);
  });
});

describe('safeNextPath', () => {
  it.each([
    ['/', '/'],
    ['/settings/members', '/settings/members'],
    ['/a?b=1#c', '/a?b=1#c'],
    ['/a/../b', '/b'],
  ])('keeps %s', (raw, expected) => {
    expect(safeNextPath(raw)).toBe(expected);
  });

  it.each([
    undefined,
    null,
    42,
    '',
    'settings',
    'https://evil.example/',
    '//evil.example',
    '/\\evil.example',
    '/.\\evil.example',
    '/.//evil.example/phish',
    '/x/..//evil.example',
    '/\tevil',
    '/%0a',
    'javascript:alert(1)',
    ' /settings',
  ])('rejects %j', (raw) => {
    const result = safeNextPath(raw);
    expect(result.startsWith('/')).toBe(true);
    expect(result.startsWith('//')).toBe(false);
    expect(new URL(result, 'http://beryl.invalid').origin).toBe('http://beryl.invalid');
  });

  it.each([
    'https://evil.example/',
    '//evil.example',
    '/\\evil.example',
    '/.\\evil.example',
    '/.//evil.example/phish',
    '/x/..//evil.example',
    '/\tevil',
  ])('maps %j to the home page', (raw) => {
    expect(safeNextPath(raw)).toBe('/');
  });
});
