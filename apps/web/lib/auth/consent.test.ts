import { describe, expect, it } from 'vitest';
import type { Viewer } from './access';
import {
  allowedRedirect,
  clientDisplayId,
  clientDisplayName,
  clientRows,
  consentSignInPath,
  CONSENT_FORM_ACTION_SOURCES,
  decideConsentAccess,
  decisionRedirect,
  describeScopes,
  parseDecision,
  readConsentQuery,
  redirectHost,
} from './consent';

const ID = 'abcDEF123_-xyz';

describe('readConsentQuery', () => {
  it.each([
    ['a valid id', { authorization_id: ID }, ID],
    [
      'a uuid',
      { authorization_id: '0b6f0c1e-9a3f-4f53-8a64-3f1f6f0a2b11' },
      '0b6f0c1e-9a3f-4f53-8a64-3f1f6f0a2b11',
    ],
    ['no id', {}, null],
    ['an empty id', { authorization_id: '' }, null],
    ['a repeated id', { authorization_id: [ID, ID] }, null],
    ['a path trick', { authorization_id: '../../admin/users' }, null],
    ['a query trick', { authorization_id: `${ID}?x=1` }, null],
    ['an encoded slash', { authorization_id: `${ID}%2F` }, null],
    ['a short id', { authorization_id: 'abc' }, null],
    ['a long id', { authorization_id: 'a'.repeat(129) }, null],
    ['a space', { authorization_id: `${ID} ` }, null],
  ])('%s', (_name, params, expected) => {
    expect(readConsentQuery(params)).toBe(expected);
  });
});

describe('consentSignInPath', () => {
  it('returns to the same consent request after sign-in', () => {
    expect(consentSignInPath(ID)).toBe(
      `/sign-in?next=%2Foauth%2Fconsent%3Fauthorization_id%3D${ID}`,
    );
  });
});

describe('decideConsentAccess', () => {
  const member = (role: 'admin' | 'editor'): Viewer => ({
    kind: 'member',
    userId: 'u1',
    role,
    displayName: null,
  });
  it.each<[string, Viewer, string]>([
    ['signed out', { kind: 'signed-out' }, 'sign-in'],
    ['not a member', { kind: 'non-member', userId: 'u1' }, 'refuse'],
    ['admin', member('admin'), 'allow'],
    ['editor', member('editor'), 'allow'],
  ])('%s', (_name, viewer, kind) => {
    expect(decideConsentAccess(viewer).kind).toBe(kind);
  });
});

describe('allowedRedirect', () => {
  it.each([
    ['claude.ai callback', 'https://claude.ai/api/mcp/auth_callback', true],
    ['claude.ai with query', 'https://claude.ai/api/mcp/auth_callback?code=x&state=y', true],
    ['loopback localhost', 'http://localhost:33418/callback', true],
    ['loopback ip', 'http://127.0.0.1:5000/cb', true],
    ['another host', 'https://evil.example/cb', false],
    ['look-alike subdomain', 'https://claude.ai.evil.example/cb', false],
    ['subdomain of claude.ai', 'https://x.claude.ai/cb', false],
    ['http claude.ai', 'http://claude.ai/api/mcp/auth_callback', false],
    ['https on another port', 'https://claude.ai:8443/cb', false],
    ['credentials', 'https://user:pw@claude.ai/cb', false],
    ['look-alike letter', 'https://\u03f2laude.ai/cb', false],
    ['trailing dot', 'https://claude.ai./cb', false],
    ['https loopback', 'https://localhost/cb', false],
    ['ipv6 loopback', 'http://[::1]:5000/cb', false],
    ['javascript', 'javascript:alert(1)', false],
    ['data', 'data:text/html,hi', false],
    ['relative', '/oauth/consent', false],
    ['protocol relative', '//claude.ai/cb', false],
    ['not a string', 42, false],
    ['too long', `https://claude.ai/${'a'.repeat(5000)}`, false],
  ])('%s', (_name, input, ok) => {
    expect(allowedRedirect(input) !== null).toBe(ok);
  });
});

describe('decisionRedirect', () => {
  const registered = 'https://claude.ai/api/mcp/auth_callback';
  it.each([
    ['code and state', `${registered}?code=c&state=s`, registered, `${registered}?code=c&state=s`],
    [
      'access denied',
      `${registered}?error=access_denied&state=s`,
      registered,
      `${registered}?error=access_denied&state=s`,
    ],
    ['other path', 'https://claude.ai/elsewhere?code=c', registered, null],
    ['other host', 'https://evil.example/api/mcp/auth_callback?code=c', registered, null],
    ['registered not allowed', 'https://evil.example/cb?code=c', 'https://evil.example/cb', null],
    [
      'loopback same port',
      'http://localhost:5000/cb?code=c',
      'http://localhost:5000/cb',
      'http://localhost:5000/cb?code=c',
    ],
    ['loopback other port', 'http://localhost:6000/cb?code=c', 'http://localhost:5000/cb', null],
    ['missing', undefined, registered, null],
  ])('%s', (_name, url, uri, expected) => {
    expect(decisionRedirect(url, uri)).toBe(expected);
  });
});

describe('redirectHost', () => {
  it.each([
    ['https://claude.ai/api/mcp/auth_callback', 'claude.ai'],
    ['http://localhost:5000/cb', 'localhost:5000'],
    ['https://evil.example/cb', null],
    ['https://\u03f2laude.ai/cb', null],
    ['https://claude.ai./cb', null],
  ])('%s', (uri, expected) => {
    expect(redirectHost(uri)).toBe(expected);
  });
});

describe('describeScopes', () => {
  it.each([
    ['known scopes', 'openid email', ['openid', 'email']],
    ['duplicates and extra spaces', ' email  email ', ['email']],
    ['unknown scope by name', 'beryl:read', ['beryl:read']],
    ['quotes and backslashes dropped', 'a"b c\\d email', ['email']],
    ['empty', '', []],
    ['not a string', null, []],
  ])('%s', (_name, input, expected) => {
    expect(describeScopes(input).map((line) => line.scope)).toEqual(expected);
  });

  it('caps the number of lines', () => {
    const many = Array.from({ length: 50 }, (_, i) => `s${i}`).join(' ');
    expect(describeScopes(many)).toHaveLength(20);
  });

  it('labels unknown scopes plainly', () => {
    expect(describeScopes('beryl:read')[0]?.label).toBe('Access named "beryl:read"');
  });
});

describe('clientDisplayName', () => {
  it.each([
    ['plain', 'Claude', 'Claude'],
    ['control characters', 'Cla\u0000ude\n\tApp', 'Cla ude App'],
    ['blank', '   ', 'An unnamed app'],
    ['right-to-left override', 'Cla\u202eude', 'Claude'],
    ['zero-width space', 'Cla\u200bude', 'Claude'],
    ['isolate', 'Cla\u2066ude', 'Claude'],
    ['no-break space', 'Claude\u00a0App', 'Claude App'],
    ['not a string', undefined, 'An unnamed app'],
    ['long', 'x'.repeat(100), `${'x'.repeat(80)}…`],
  ])('%s', (_name, input, expected) => {
    expect(clientDisplayName(input)).toBe(expected);
  });
});

describe('clientDisplayId', () => {
  const uuid = '0b6f0c1e-9a3f-4f53-8a64-3f1f6f0a2b11';
  it.each([
    ['a uuid', uuid, uuid],
    ['underscore', 'a_b-C9', 'a_b-C9'],
    ['control character', `${uuid}\u0000`, 'Unknown'],
    ['space', ` ${uuid}`, 'Unknown'],
    ['bidirectional override', 'ab\u202ecd', 'Unknown'],
    ['markup', '<b>x</b>', 'Unknown'],
    ['empty', '', 'Unknown'],
    ['not a string', undefined, 'Unknown'],
    ['too long', 'x'.repeat(129), 'Unknown'],
    ['longest', 'x'.repeat(128), 'x'.repeat(128)],
  ])('%s', (_name, input, expected) => {
    expect(clientDisplayId(input)).toBe(expected);
  });
});

describe('clientRows', () => {
  it.each([
    [
      'name, id and host',
      { id: 'c-1', name: 'Claude' },
      'claude.ai',
      [
        ['App name', 'Claude'],
        ['App ID', 'c-1'],
        ['Sends you back to', 'claude.ai'],
      ],
    ],
    [
      'look-alike name shows the real id and host',
      { id: 'c-evil', name: 'Claude (official)' },
      'localhost:5000',
      [
        ['App name', 'Claude (official)'],
        ['App ID', 'c-evil'],
        ['Sends you back to', 'localhost:5000'],
      ],
    ],
    [
      'missing values',
      {},
      'claude.ai',
      [
        ['App name', 'An unnamed app'],
        ['App ID', 'Unknown'],
        ['Sends you back to', 'claude.ai'],
      ],
    ],
    [
      'markup stays as text',
      { id: 'x-1', name: '<img src=x>' },
      'claude.ai',
      [
        ['App name', '<img src=x>'],
        ['App ID', 'x-1'],
        ['Sends you back to', 'claude.ai'],
      ],
    ],
  ])('%s', (_name, client, host, expected) => {
    expect(clientRows(client, host).map((row) => [row.label, row.value])).toEqual(expected);
  });
});

describe('parseDecision', () => {
  it.each([
    ['approve', 'approve'],
    ['deny', 'deny'],
    ['APPROVE', null],
    ['', null],
    [null, null],
  ])('%j', (input, expected) => {
    expect(parseDecision(input)).toBe(expected);
  });
});

describe('CONSENT_FORM_ACTION_SOURCES', () => {
  it('lists the allowed redirect origins as CSP sources', () => {
    expect(CONSENT_FORM_ACTION_SOURCES).toEqual([
      'https://claude.ai',
      'http://localhost:*',
      'http://127.0.0.1:*',
    ]);
  });
});
