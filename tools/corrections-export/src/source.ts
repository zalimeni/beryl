import postgres from 'postgres';
import type { Connection } from './config';
import type { RawRow } from './rows';

/** Where rows come from. The real one is Postgres; tests use a stub. */
export interface ExportSource {
  /** Rows with created_on on or after `since` (all rows when null), oldest first, at most `limit`. */
  fetchSince(since: string | null, limit: number): Promise<RawRow[]>;
}

/**
 * A read-only Postgres source. TLS is always on. With a CA certificate the
 * server's certificate and host name are verified; without one the link is
 * encrypted but not verified (sslmode=require). Prepared statements are off,
 * so it also works through the pooler's transaction mode. One connection,
 * short timeouts, and a read-only transaction. Before it reads, it checks
 * that it is really the export role.
 */
export function postgresSource(connection: Connection, ca?: string): ExportSource {
  return {
    async fetchSince(since, limit) {
      const sql = postgres({
        host: connection.host,
        port: connection.port,
        user: connection.user,
        pass: connection.password,
        database: connection.database,
        ssl: ca ? { ca, rejectUnauthorized: true } : 'require',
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
        });
      } finally {
        await sql.end({ timeout: 5 });
      }
    },
  };
}
