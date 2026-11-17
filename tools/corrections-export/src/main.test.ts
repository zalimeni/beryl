import { afterEach, describe, expect, it, vi } from 'vitest';

const postgresSource = vi.fn();
const runExport = vi.fn();
vi.mock('./source', () => ({ postgresSource }));
vi.mock('./export', () => ({ runExport }));

const { main } = await import('./main');

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('main', () => {
  it.each([[{}], [{ FIXTURE_EXPORT_DATABASE_URL: '' }], [{ FIXTURE_EXPORT_DATABASE_URL: '   ' }]])(
    'with no secret (%o) prints one line, exits 0, and connects nowhere',
    async (env) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      expect(await main(env)).toBe(0);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe(
        'FIXTURE_EXPORT_DATABASE_URL is not set. Nothing to export.',
      );
      expect(postgresSource).not.toHaveBeenCalled();
      expect(runExport).not.toHaveBeenCalled();
    },
  );

  it('refuses another login without printing the string', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const code = await main({
      FIXTURE_EXPORT_DATABASE_URL: 'postgresql://postgres.abcdefghij:secret-value@h:5432/postgres',
    });
    expect(code).toBe(1);
    expect(postgresSource).not.toHaveBeenCalled();
    expect(JSON.stringify(error.mock.calls)).not.toContain('secret-value');
  });

  it.each([[undefined], [''], ['  '], ['not a certificate']])(
    'refuses to connect without a CA certificate (%j)',
    async (ca) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = await main({
        FIXTURE_EXPORT_DATABASE_URL: 'postgresql://fixture_export.abcdefghij:pw@h:5432/postgres',
        FIXTURE_EXPORT_DATABASE_CA: ca,
      });
      expect(code).toBe(1);
      expect(postgresSource).not.toHaveBeenCalled();
      expect(runExport).not.toHaveBeenCalled();
      expect(error.mock.calls[0]?.[0]).toContain('FIXTURE_EXPORT_DATABASE_CA');
    },
  );

  it('connects with a verified certificate when the CA is set', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    runExport.mockResolvedValueOnce({ changed: false, rowsRead: 0 });
    const ca = '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----';
    const code = await main({
      FIXTURE_EXPORT_DATABASE_URL: 'postgresql://fixture_export.abcdefghij:pw@h:5432/postgres',
      FIXTURE_EXPORT_DATABASE_CA: ca,
    });
    expect(code).toBe(0);
    expect(postgresSource.mock.calls[0]?.[1]).toEqual({ ca, rejectUnauthorized: true });
  });

  it('prints only an error code when the export fails', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    runExport.mockRejectedValueOnce(
      Object.assign(
        new Error('password authentication failed for user fixture_export.abcdefghij'),
        {
          code: '28P01',
        },
      ),
    );
    const code = await main({
      FIXTURE_EXPORT_DATABASE_URL: 'postgresql://fixture_export.abcdefghij:pw@h:5432/postgres',
      FIXTURE_EXPORT_DATABASE_CA: '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----',
    });
    expect(code).toBe(1);
    expect(error.mock.calls).toEqual([['export failed (28P01)']]);
  });
});
