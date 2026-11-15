import { describe, expect, it } from 'vitest';
import { parseClientEnv } from './client';
import { EnvError } from './parse';
import { parseServerEnv, requireSecretKey } from './server';

const validClient = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fake-publishable-value',
};
const fakeSecret = 'fake-secret-value';

describe('parseClientEnv', () => {
  it('parses a valid set', () => {
    expect(parseClientEnv(validClient)).toEqual(validClient);
  });

  it.each(['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'])(
    'throws and names %s when it is missing',
    (name) => {
      const source: Record<string, string | undefined> = { ...validClient };
      delete source[name];
      expect(() => parseClientEnv(source)).toThrow(name);
      expect(() => parseClientEnv(source)).toThrow(EnvError);
    },
  );

  it('treats an empty value as missing', () => {
    expect(() =>
      parseClientEnv({ ...validClient, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' }),
    ).toThrow('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  });

  it('names every missing variable in one error', () => {
    try {
      parseClientEnv({});
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError);
      expect((error as EnvError).variables).toEqual([
        'NEXT_PUBLIC_SUPABASE_URL',
        'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      ]);
    }
  });

  it('rejects a URL that is not a URL, without echoing the value', () => {
    const bad = 'not-a-url-marker';
    const run = () => parseClientEnv({ ...validClient, NEXT_PUBLIC_SUPABASE_URL: bad });
    expect(run).toThrow('NEXT_PUBLIC_SUPABASE_URL');
    expect(run).not.toThrow(bad);
  });

  it('never contains server-only names or values', () => {
    const result = parseClientEnv({ ...validClient, SUPABASE_SECRET_KEY: fakeSecret });
    expect(Object.keys(result)).not.toContain('SUPABASE_SECRET_KEY');
    expect(JSON.stringify(result)).not.toContain(fakeSecret);
  });
});

describe('parseServerEnv', () => {
  it('parses a valid set without the optional secret key', () => {
    expect(parseServerEnv(validClient)).toEqual(validClient);
  });

  it('includes the secret key when set', () => {
    expect(parseServerEnv({ ...validClient, SUPABASE_SECRET_KEY: fakeSecret })).toEqual({
      ...validClient,
      SUPABASE_SECRET_KEY: fakeSecret,
    });
  });

  it('still requires the client variables', () => {
    expect(() => parseServerEnv({ SUPABASE_SECRET_KEY: fakeSecret })).toThrow(
      'NEXT_PUBLIC_SUPABASE_URL',
    );
  });
});

describe('requireSecretKey', () => {
  it('returns the key when set', () => {
    const env = parseServerEnv({ ...validClient, SUPABASE_SECRET_KEY: fakeSecret });
    expect(requireSecretKey(env)).toBe(fakeSecret);
  });

  it('throws an EnvError that names the key when it is unset', () => {
    const env = parseServerEnv(validClient);
    expect(() => requireSecretKey(env)).toThrow(EnvError);
    expect(() => requireSecretKey(env)).toThrow('SUPABASE_SECRET_KEY is missing');
  });
});
