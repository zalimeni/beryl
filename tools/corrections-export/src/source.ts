import postgres from 'postgres';
import type { Connection, SslOptions } from './config';
import type { FeedbackRow } from './feedback';
import type { RawRow } from './rows';

/** Where rows come from. The real one is Postgres; tests use a stub. */
export interface ExportSource {
  /** Rows with created_on on or after `since` (all rows when null), oldest first, at most `limit`. */
  fetchSince(since: string | null, limit: number): Promise<RawRow[]>;
  /**
   * Shared import fixes (feedback of kind `import_fixes`) with a day on or after `since`,
   * oldest first, at most `limit`. Null when this login cannot read them (the view is not
   * there yet), so the export still runs. Optional: a source may not have them.
   */
  fetchFeedbackSince?(since: string | null, limit: number): Promise<FeedbackRow[] | null>;
}

/** Postgres code for "no such view" or "no such schema": the migration is not applied yet. */
const MISSING = new Set(['42P01', '3F000']);

/**
 * A read-only Postgres source. TLS is always on, and the server's
 * certificate and host name are always verified against the given CA (see
 * `sslOptions` in config.ts, which refuses a missing CA). Prepared statements are off,
 * so it also works through the pooler's transaction mode. One connection,
 * short timeouts, and a read-only transaction. Before it reads, it checks
 * that it is really the export role.
 */
export function postgresSource(connection: Connection, ssl: SslOptions): ExportSource {
  /** One short read-only transaction as the export role. */
  async function readOnly<T>(read: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    const sql = postgres({
      host: connection.host,
      port: connection.port,
      user: connection.user,
      pass: connection.password,
      database: connection.database,
      ssl,
      prepare: false,
      max: 1,
      connect_timeout: 15,
      idle_timeout: 5,
      query_timeout: 60,
      fetch_types: false,
      onnotice: false,
      connection: { application_name: 'beryl-corrections-export' },
    });
    try {
      return await sql.begin('read only', async (tx) => {
        await tx`set local statement_timeout = '20s'`;
        const [who] = await tx<{ role: string; ro: string }[]>`
          select current_user as role, pg_catalog.current_setting('transaction_read_only') as ro`;
        if (who?.role !== 'fixture_export' || who.ro !== 'on') {
          throw new Error('connected as the wrong role, or not read-only');
        }
        return read(tx);
      });
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  return {
    fetchSince: (since, limit) =>
      readOnly(async (tx) => {
        const rows = await tx<RawRow[]>`
          select original_text,
                 parsed::text as parsed,
                 corrected::text as corrected,
                 kind::text as kind,
                 parser_version,
                 pg_catalog.array_to_json(flag_reasons)::text as flag_reasons,
                 created_on::text as created_on
          from public.fixture_export_lines
          where created_on >= ${since ?? '0001-01-01'}::date
          order by created_on, original_text
          limit ${limit}`;
        return [...rows];
      }),
    async fetchFeedbackSince(since, limit) {
      try {
        return await readOnly(async (tx) => {
          const rows = await tx<FeedbackRow[]>`
            select original_text,
                   parsed::text as parsed,
                   corrected::text as corrected,
                   kind,
                   parser_version,
                   flag_reasons::text as flag_reasons,
                   created_on,
                   shared_on::text as shared_on
            from fixture_export_api.fixture_export_import_fixes
            where shared_on >= ${since ?? '0001-01-01'}::date
            order by shared_on, created_on, original_text
            limit ${limit}`;
          return [...rows];
        });
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code: unknown }).code)
            : '';
        // A view that is there but refused (42501) is a setup error: fail, do not skip.
        if (MISSING.has(code)) return null;
        throw error;
      }
    },
  };
}
