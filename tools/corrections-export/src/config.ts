/*
 * The connection string comes from the secret FIXTURE_EXPORT_DATABASE_URL.
 * It is parsed here, by hand, so that nothing in it can turn TLS off or make
 * the client read a file: query parameters are ignored. No error message
 * ever includes any part of it.
 */

export const ENV_URL = 'FIXTURE_EXPORT_DATABASE_URL';
export const ENV_CA = 'FIXTURE_EXPORT_DATABASE_CA';
export const ROLE = 'fixture_export';

export interface Connection {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/**
 * Read the connection string. The user must be the export role: plain
 * `fixture_export` for a direct connection, or `fixture_export.<project ref>`
 * for the shared pooler. Any other user is refused before anything connects,
 * so a stronger login put in the secret by mistake is never used.
 */
export function parseConnection(url: string): Connection {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new ConfigError(`${ENV_URL} is not a valid connection string`);
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new ConfigError(`${ENV_URL} must start with postgresql://`);
  }
  const user = decodeURIComponent(parsed.username);
  if (user !== ROLE && !/^fixture_export\.[a-z0-9]{1,40}$/.test(user)) {
    throw new ConfigError(`${ENV_URL} must use the ${ROLE} login`);
  }
  const password = decodeURIComponent(parsed.password);
  if (password === '') throw new ConfigError(`${ENV_URL} has no password`);
  if (parsed.hostname === '') throw new ConfigError(`${ENV_URL} has no host`);
  const port = parsed.port === '' ? 5432 : Number(parsed.port);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '')) || 'postgres';
  return { host: parsed.hostname, port, user, password, database };
}

/** What the TLS layer is given. `rejectUnauthorized` is always true. */
export interface SslOptions {
  ca: string;
  rejectUnauthorized: true;
}

/**
 * Read the CA certificate the server's certificate is checked against.
 * It is required. Without it, or with text that is not a PEM certificate,
 * this throws before anything connects. The message never holds the value.
 */
export function sslOptions(ca: string | undefined): SslOptions {
  const pem = ca?.trim();
  if (!pem) {
    throw new ConfigError(
      `${ENV_CA} is not set. The export will not connect without checking the server certificate.`,
    );
  }
  if (!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(pem)) {
    throw new ConfigError(`${ENV_CA} is not a PEM certificate`);
  }
  return { ca: pem, rejectUnauthorized: true };
}
