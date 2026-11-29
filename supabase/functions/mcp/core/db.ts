// GENERATED from packages/core/src/connector/db.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Read Beryl's data through PostgREST as the signed-in person. The fetch is
// passed in, so this file does no I/O of its own.
//
// Every request carries the project's publishable key as `apikey` and the
// caller's own access token as `Authorization`. PostgREST runs the query
// as the `authenticated` role with that user's claims, so row-level
// security decides what comes back. No secret or service-role key is used.

/** The connector's read access to the database. */
export interface Db {
  /** Rows of a table or view. `params` holds PostgREST select, filter, and order parameters. */
  select(table: string, params: URLSearchParams): Promise<unknown[]>;
  /** Call a SQL function, with named arguments as JSON. Runs as the caller. */
  rpc(fn: string, args?: Record<string, unknown>): Promise<unknown>;
}

/** A PostgREST request failed. Holds only the status and PostgREST's error code. */
export class DbError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`database request failed: ${status}${code === null ? '' : ` ${code}`}`);
    this.name = 'DbError';
  }
}

export interface UserDbOptions {
  /** The project URL, such as `https://<project-ref>.supabase.co`. */
  readonly supabaseUrl: string;
  /** The project's publishable (or legacy anon) key. Never a secret key. */
  readonly publishableKey: string;
  /** The caller's verified access token. */
  readonly accessToken: string;
  readonly fetch: typeof fetch;
  /** Milliseconds before a request is given up. */
  readonly timeoutMs?: number;
}

const NAME = /^[a-z_][a-z0-9_]*$/;

/** A Db that queries as the caller. */
export function createUserDb(options: UserDbOptions): Db {
  const base = `${options.supabaseUrl.replace(/\/+$/, '')}/rest/v1`;
  const headers = {
    apikey: options.publishableKey,
    authorization: `Bearer ${options.accessToken}`,
    accept: 'application/json',
  };
  const timeoutMs = options.timeoutMs ?? 10_000;

  async function request(url: string, init: RequestInit): Promise<unknown> {
    const response = await options.fetch(url, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new DbError(response.status, errorCode(body));
    return body;
  }

  return {
    async select(table, params) {
      if (!NAME.test(table)) throw new Error(`bad table name ${table}`);
      const body = await request(`${base}/${table}?${params.toString()}`, { method: 'GET' });
      if (!Array.isArray(body)) throw new DbError(200, 'not_an_array');
      return body;
    },
    async rpc(fn, args = {}) {
      if (!NAME.test(fn)) throw new Error(`bad function name ${fn}`);
      return request(`${base}/rpc/${fn}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(args),
      });
    },
  };
}

function errorCode(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === 'string' ? code.slice(0, 20) : null;
}
