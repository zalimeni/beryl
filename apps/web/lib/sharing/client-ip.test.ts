import { describe, expect, it } from 'vitest';
import { clientIp } from './client-ip';

const from = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});

describe('clientIp', () => {
  it.each([
    [
      'the platform header first',
      { 'x-vercel-forwarded-for': '203.0.113.5', 'x-forwarded-for': '1.1.1.1' },
      '203.0.113.5',
    ],
    ['the first of a list', { 'x-vercel-forwarded-for': '203.0.113.5, 10.0.0.1' }, '203.0.113.5'],
    ['x-real-ip next', { 'x-real-ip': '198.51.100.7' }, '198.51.100.7'],
    ['x-forwarded-for last', { 'x-forwarded-for': '198.51.100.8, 10.0.0.2' }, '198.51.100.8'],
    ['ipv6, lowercased', { 'x-vercel-forwarded-for': '2001:DB8::1' }, '2001:db8::1'],
    ['nothing', {}, 'unknown'],
    ['junk is not an address', { 'x-vercel-forwarded-for': "'; drop table" }, 'unknown'],
    [
      'junk falls through to the next',
      { 'x-vercel-forwarded-for': 'x', 'x-real-ip': '192.0.2.4' },
      '192.0.2.4',
    ],
  ])('%s', (_name, headers, expected) => {
    expect(clientIp(from(headers))).toBe(expected);
  });
});
