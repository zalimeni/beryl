import { describe, expect, it } from 'vitest';
import { connectorSettings, publishableKey } from './config';

const env = (values: Record<string, string>) => (name: string) => values[name];
const base = { SUPABASE_URL: 'https://ref.example.test/', SUPABASE_ANON_KEY: 'anon-key' };

describe('connectorSettings', () => {
  it('derives every URL from SUPABASE_URL', () => {
    expect(connectorSettings(env(base))).toEqual({
      config: {
        resourceUrl: 'https://ref.example.test/functions/v1/mcp',
        issuer: 'https://ref.example.test/auth/v1',
        allowedOrigins: ['https://claude.ai', 'https://claude.com'],
        appUrl: null,
      },
      supabaseUrl: 'https://ref.example.test',
      publishableKey: 'anon-key',
      jwksUrl: 'https://ref.example.test/auth/v1/.well-known/jwks.json',
    });
  });

  it('takes overrides for the MCP URL, the issuer, and extra origins', () => {
    const settings = connectorSettings(
      env({
        ...base,
        MCP_RESOURCE_URL: 'https://api.example.test/mcp/',
        MCP_AUTH_ISSUER: 'https://auth.example.test/auth/v1',
        MCP_ALLOWED_ORIGINS: ' https://a.example.test , ',
      }),
    );
    expect(settings.config.resourceUrl).toBe('https://api.example.test/mcp');
    expect(settings.config.issuer).toBe('https://auth.example.test/auth/v1');
    expect(settings.jwksUrl).toBe('https://auth.example.test/auth/v1/.well-known/jwks.json');
    expect(settings.config.allowedOrigins).toContain('https://a.example.test');
  });

  it.each([
    ['https://app.example.test/', 'https://app.example.test'],
    ['https://app.example.test/beryl?x=1', 'https://app.example.test/beryl'],
    ['javascript:alert(1)', null],
    ['not a url', null],
  ])('reads BERYL_APP_URL %j', (value, expected) => {
    expect(connectorSettings(env({ ...base, BERYL_APP_URL: value })).config.appUrl).toBe(expected);
  });

  it.each([
    [{}, /SUPABASE_URL is not set/],
    [{ SUPABASE_URL: 'not a url' }, /not a URL/],
    [{ ...base, MCP_RESOURCE_URL: 'http://api.example.test/mcp' }, /must use https/],
  ])('refuses %j', (values, message) => {
    expect(() => connectorSettings(env(values))).toThrow(message);
  });
});

describe('publishableKey', () => {
  it.each([
    [{ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}' }, 'sb_publishable_x'],
    [{ SUPABASE_PUBLISHABLE_KEYS: '{}', SUPABASE_ANON_KEY: 'legacy' }, 'legacy'],
    [{ SUPABASE_ANON_KEY: 'legacy' }, 'legacy'],
  ])('reads %j', (values, expected) => {
    expect(publishableKey(env(values))).toBe(expected);
  });

  it.each([
    [{}, /no Supabase publishable key/],
    [{ SUPABASE_ANON_KEY: 'sb_secret_abc' }, /refusing a secret key/],
  ])('refuses %j', (values, message) => {
    expect(() => publishableKey(env(values))).toThrow(message);
  });

  it('never reads a secret or service-role variable', () => {
    const read: string[] = [];
    connectorSettings((name) => {
      read.push(name);
      return base[name as keyof typeof base];
    });
    expect(read.filter((name) => /SECRET|SERVICE/.test(name))).toEqual([]);
  });
});
