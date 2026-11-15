import { ConfigError, ENV_CA, ENV_URL, parseConnection } from './config';
import { runExport } from './export';
import { postgresSource } from './source';

/**
 * Entry point. With no connection string it prints one line and exits 0
 * before it loads any connection code path, so a copy of the repo without
 * the secret does nothing. It never prints the connection string, a row,
 * or a server error message (which can hold the user name).
 */
export async function main(env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const url = env[ENV_URL]?.trim();
  if (!url) {
    console.log(`${ENV_URL} is not set. Nothing to export.`);
    return 0;
  }
  try {
    const connection = parseConnection(url);
    const ca = env[ENV_CA]?.trim() || undefined;
    if (!ca) console.log(`${ENV_CA} is not set: TLS is on, but the server is not verified.`);
    const result = await runExport({ source: postgresSource(connection, ca) });
    console.log(
      result.changed
        ? `export done: ${result.rowsRead} rows read, files updated`
        : `export done: ${result.rowsRead} rows read, nothing new`,
    );
    return 0;
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
    } else {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code: unknown }).code).replace(/[^A-Za-z0-9_]/g, '')
          : error instanceof Error
            ? error.name
            : 'unknown';
      console.error(`export failed (${code})`);
    }
    return 1;
  }
}
