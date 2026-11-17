import { describe, expect, it } from 'vitest';
import { ConfigError, sslOptions, parseConnection } from './config';

// Placeholder values only.
describe('parseConnection', () => {
  it('reads a pooler string for the export role, and ignores query parameters', () => {
    expect(
      parseConnection(
        'postgresql://fixture_export.abcdefghij:p%40ss@pooler.example.com:5432/postgres?sslmode=disable&sslrootcert=/etc/passwd',
      ),
    ).toEqual({
      host: 'pooler.example.com',
      port: 5432,
      user: 'fixture_export.abcdefghij',
      password: 'p@ss',
      database: 'postgres',
    });
  });

  it('reads a direct string with the plain role name', () => {
    expect(parseConnection('postgres://fixture_export:pw@db.example.com/postgres').user).toBe(
      'fixture_export',
    );
  });

  it.each([
    ['not a URL', 'nope'],
    ['another scheme', 'mysql://fixture_export:pw@h/db'],
    ['the main login', 'postgresql://postgres.abcdefghij:secret-value@h:5432/postgres'],
    ['a look-alike role', 'postgresql://fixture_export_admin:secret-value@h/postgres'],
    ['no password', 'postgresql://fixture_export@h/postgres'],
  ])('refuses %s, without echoing it', (_name, url) => {
    let error: unknown;
    try {
      parseConnection(url);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).not.toContain('secret-value');
    expect((error as Error).message).not.toContain('abcdefghij');
  });
});

describe('sslOptions', () => {
  // Placeholder text, not a real certificate.
  const pem = '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----';

  it.each([
    ['plain', pem],
    ['with surrounding whitespace', `\n  ${pem}\n`],
  ])('verifies the server with a CA that is set (%s)', (_name, ca) => {
    expect(sslOptions(ca)).toEqual({ ca: pem, rejectUnauthorized: true });
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['blank', '  \n '],
    ['not a certificate', 'secret-value'],
    ['a private key', '-----BEGIN PRIVATE KEY-----\nsecret-value\n-----END PRIVATE KEY-----'],
  ])('refuses a CA that is %s, without echoing it', (_name, ca) => {
    let error: unknown;
    try {
      sslOptions(ca);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain('FIXTURE_EXPORT_DATABASE_CA');
    expect((error as Error).message).not.toContain('secret-value');
  });
});
