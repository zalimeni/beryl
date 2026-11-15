import { describe, expect, it } from 'vitest';
import { parseClientEnv, parseGoogleEnabled } from './client';
import { EnvError } from './parse';
import { parseServerEnv } from './server';

const validClient = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fake-publishable-value',
};
const fakeServerOnly = 'fake-server-only-value';

const withFlagOff = { ...validClient, NEXT_PUBLIC_AUTH_GOOGLE_ENABLED: false };

describe('parseGoogleEnabled', () => {
  it.each([
    ['true', true],
    [undefined, false],
    ['', false],
    ['false', false],
    ['TRUE', false],
    ['True', false],
    ['1', false],
    ['yes', false],
    [' true', false],
  ])('reads %j as %s', (value, expected) => {
    expect(parseGoogleEnabled(value)).toBe(expected);
  });
});

describe('parseClientEnv', () => {
  it('parses a valid set, with Google off by default', () => {
    expect(parseClientEnv(validClient)).toEqual(withFlagOff);
  });

  it('turns Google on only for the exact value true', () => {
    const on = parseClientEnv({ ...validClient, NEXT_PUBLIC_AUTH_GOOGLE_ENABLED: 'true' });
    expect(on.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED).toBe(true);
    const other = parseClientEnv({ ...validClient, NEXT_PUBLIC_AUTH_GOOGLE_ENABLED: '1' });
    expect(other.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED).toBe(false);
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

  it('drops every variable it does not know', () => {
    const result = parseClientEnv({ ...validClient, SERVER_ONLY_EXAMPLE: fakeServerOnly });
    expect(Object.keys(result)).not.toContain('SERVER_ONLY_EXAMPLE');
    expect(JSON.stringify(result)).not.toContain(fakeServerOnly);
  });
});

describe('parseServerEnv', () => {
  it('parses a valid set', () => {
    expect(parseServerEnv(validClient)).toEqual(withFlagOff);
  });

  it('keeps only the variables it knows', () => {
    expect(parseServerEnv({ ...validClient, SERVER_ONLY_EXAMPLE: fakeServerOnly })).toEqual(
      withFlagOff,
    );
  });

  it('still requires the client variables', () => {
    expect(() => parseServerEnv({})).toThrow('NEXT_PUBLIC_SUPABASE_URL');
  });
});
