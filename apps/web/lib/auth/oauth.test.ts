import { describe, expect, it } from 'vitest';
import {
  CALLBACK_PATH,
  exchangeNotice,
  nextCookieOptions,
  oauthCallbackUrl,
  readCallback,
  signInPath,
} from './oauth';

describe('oauthCallbackUrl', () => {
  it.each([
    ['https://beryl.example', 'beryl.example', 'https://beryl.example/auth/callback'],
    [
      'https://beryl.example:8443',
      'beryl.example:8443',
      'https://beryl.example:8443/auth/callback',
    ],
    ['https://beryl.example', 'Beryl.Example', 'https://beryl.example/auth/callback'],
    [
      'https://beryl.example',
      'beryl.example, proxy.internal',
      'https://beryl.example/auth/callback',
    ],
    ['http://localhost:3000', 'localhost:3000', 'http://localhost:3000/auth/callback'],
    ['http://127.0.0.1:3000', '127.0.0.1:3000', 'http://127.0.0.1:3000/auth/callback'],
  ])('builds the callback from %s (host %s)', (origin, host, expected) => {
    expect(oauthCallbackUrl(origin, host)).toBe(expected);
  });

  it.each([
    ['no origin', null, 'beryl.example'],
    ['no host', 'https://beryl.example', null],
    ['an empty origin', '', 'beryl.example'],
    ['the opaque origin', 'null', 'beryl.example'],
    ['another host', 'https://evil.example', 'beryl.example'],
    ['a look-alike host', 'https://beryl.example.evil.example', 'beryl.example'],
    ['another port', 'https://beryl.example:444', 'beryl.example'],
    ['plain http', 'http://beryl.example', 'beryl.example'],
    ['a path', 'https://beryl.example/x', 'beryl.example'],
    ['a trailing slash', 'https://beryl.example/', 'beryl.example'],
    ['credentials', 'https://user@beryl.example', 'beryl.example'],
    ['a query', 'https://beryl.example?x=1', 'beryl.example'],
    ['upper case', 'https://Beryl.Example', 'beryl.example'],
    ['another scheme', 'javascript:alert(1)', 'beryl.example'],
    ['a file URL', 'file:///etc/passwd', ''],
    ['not a URL', 'beryl.example', 'beryl.example'],
  ])('refuses %s', (_name, origin, host) => {
    expect(oauthCallbackUrl(origin, host)).toBeNull();
  });
});

describe('readCallback', () => {
  const read = (query: string) => readCallback(new URLSearchParams(query));

  it('exchanges a code', () => {
    expect(read('code=abc-123')).toEqual({ kind: 'exchange', code: 'abc-123' });
  });

  it.each([
    'error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed',
    'error_code=signup_disabled',
    'code=abc&error_code=signup_disabled',
  ])('reports no account for %s', (query) => {
    expect(read(query)).toEqual({
      kind: 'fail',
      notice: 'no-account',
      errorCode: 'signup_disabled',
    });
  });

  it.each([
    ['error=access_denied', 'access_denied'],
    ['error=server_error&error_code=unexpected_failure', 'unexpected_failure'],
    ['code=abc&error=access_denied', 'access_denied'],
    ['', null],
    ['code=', null],
    [`code=${'x'.repeat(1025)}`, null],
  ])('fails generically for %j', (query, errorCode) => {
    expect(read(query)).toEqual({ kind: 'fail', notice: 'google', errorCode });
  });
});

describe('exchangeNotice', () => {
  it.each([
    ['signup_disabled', 'no-account'],
    ['flow_state_not_found', 'google'],
    ['bad_code_verifier', 'google'],
    [undefined, 'google'],
  ] as const)('maps %s to %s', (code, notice) => {
    expect(exchangeNotice(code)).toBe(notice);
  });
});

describe('signInPath', () => {
  it.each([
    ['google', '/', '/sign-in?error=google'],
    ['no-account', '/', '/sign-in?error=no-account'],
    ['google', '/settings/members', '/sign-in?error=google&next=%2Fsettings%2Fmembers'],
  ] as const)('builds %s with next %s', (notice, next, expected) => {
    expect(signInPath(notice, next)).toBe(expected);
  });

  it('always stays on this site', () => {
    const path = signInPath('google', '/a?b=1#c');
    expect(path.startsWith('/sign-in?')).toBe(true);
    expect(new URL(path, 'http://beryl.invalid').origin).toBe('http://beryl.invalid');
  });
});

describe('nextCookieOptions', () => {
  it('scopes the cookie to the callback and keeps it from scripts', () => {
    expect(nextCookieOptions(true)).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: CALLBACK_PATH,
      maxAge: 600,
    });
    expect(nextCookieOptions(false).secure).toBe(false);
  });
});
