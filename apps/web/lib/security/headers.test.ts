import { describe, expect, it } from 'vitest';
import { buildCsp, buildSecurityHeaders, supabaseOrigins } from './headers';

const url = 'https://example.invalid';

describe('supabaseOrigins', () => {
  it.each([
    [
      'https url',
      'https://abc.example.invalid/rest/v1',
      ['https://abc.example.invalid', 'wss://abc.example.invalid'],
    ],
    [
      'local http with port',
      'http://127.0.0.1:54321',
      ['http://127.0.0.1:54321', 'ws://127.0.0.1:54321'],
    ],
    ['unset', undefined, []],
    ['empty', '', []],
    ['not a url', 'nope', []],
    ['wrong scheme', 'ftp://example.invalid', []],
  ])('%s', (_name, input, expected) => {
    expect(supabaseOrigins(input)).toEqual(expected);
  });
});

describe('buildCsp', () => {
  it.each([
    "default-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://claude.ai http://localhost:* http://127.0.0.1:*",
    "img-src 'self' https: data:",
    "connect-src 'self' https://example.invalid wss://example.invalid",
  ])('contains %s', (directive) => {
    expect(buildCsp({ supabaseUrl: url }).split('; ')).toContain(directive);
  });

  it.each([
    ['production', false, false],
    ['development', true, true],
  ])('eval only in dev (%s)', (_name, dev, allowed) => {
    expect(buildCsp({ supabaseUrl: url, dev }).includes("'unsafe-eval'")).toBe(allowed);
  });

  it('limits connect-src to this site when no Supabase URL is set', () => {
    expect(buildCsp().split('; ')).toContain("connect-src 'self'");
  });
});

describe('buildSecurityHeaders', () => {
  const headers = new Map(buildSecurityHeaders({ supabaseUrl: url }).map((h) => [h.key, h.value]));

  it.each([
    ['X-Frame-Options', 'DENY'],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
    ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'],
  ])('sets %s', (key, value) => {
    expect(headers.get(key)).toBe(value);
  });

  it('sends the policy as report-only, not enforced', () => {
    expect(headers.has('Content-Security-Policy-Report-Only')).toBe(true);
    expect(headers.has('Content-Security-Policy')).toBe(false);
  });
});
