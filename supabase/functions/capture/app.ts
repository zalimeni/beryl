// Supabase Edge Function: share a recipe link to Beryl (Deno).
//
// The contract and the setup steps are in docs/share-to-beryl.md. All
// request handling is in core/handler.ts, a copy of packages/core (see its
// header). This file builds the handler from an environment, a fetch
// function, and a name lookup, so app.test.ts can run it with fakes.
// index.ts only serves it.
//
// Two different uses of fetch, kept apart:
//
// - Database calls go to SUPABASE_URL with the secret key, and only to the
//   four capture functions through PostgREST. service_role can do nothing
//   else through them: each function checks the device token hash, that
//   the device is a capture device whose issuer is still a member, and the
//   rate limit.
// - Recipe pages go through core/fetch-page.ts, the URL import's SSRF
//   guard: https only, public names only, every resolved address checked,
//   at most 3 redirects each checked again, 8 seconds, 2 MB, no
//   credentials. The secret key is never sent there.

import { createCaptureHandler, type CaptureFunction, type RpcResult } from './core/handler.ts';
import { fetchRecipePage } from './core/fetch-page.ts';

/** The part of `Deno.env` this function reads. */
export interface Env {
  get(name: string): string | undefined;
}

/** Every address a name resolves to. */
export type Resolve = (hostname: string) => Promise<string[]>;

/**
 * Look a name up with Deno's resolver: its A and AAAA records. A name with
 * no records of one kind is fine; any other error fails, and the fetch
 * guard then refuses the page.
 */
export const resolveWithDeno: Resolve = async (hostname) => {
  const lookups = await Promise.all(
    (['A', 'AAAA'] as const).map((type) =>
      Deno.resolveDns(hostname, type).catch((error: unknown) => {
        if (error instanceof Deno.errors.NotFound) return [] as string[];
        throw error;
      }),
    ),
  );
  return lookups.flat();
};

/** The secret key: a new-style secret key if there is one, else the legacy key. */
function secretKey(env: Env): string {
  const keys = env.get('SUPABASE_SECRET_KEYS');
  if (keys) {
    const parsed: unknown = JSON.parse(keys);
    const value = (parsed as Record<string, unknown>)['default'];
    if (typeof value === 'string' && value !== '') return value;
  }
  const legacy = env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  throw new Error('no Supabase secret key in the environment');
}

function supabaseUrl(env: Env): string {
  const url = env.get('SUPABASE_URL');
  if (!url) throw new Error('SUPABASE_URL is not set');
  return url.replace(/\/+$/, '');
}

/** Build the request handler. Throws when the environment has no URL or key. */
export function createApp(
  env: Env,
  fetchFn: typeof fetch,
  resolve: Resolve,
): (request: Request) => Promise<Response> {
  const baseUrl = supabaseUrl(env);
  const key = secretKey(env);
  // New secret keys go on the apikey header only. A legacy key is a JWT, and
  // PostgREST reads the role from the Authorization header.
  const authHeaders: Record<string, string> = key.startsWith('sb_')
    ? { apikey: key }
    : { apikey: key, authorization: `Bearer ${key}` };

  async function rpc(fn: CaptureFunction, args: Record<string, unknown>): Promise<RpcResult> {
    const response = await fetchFn(`${baseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
      // PostgREST never redirects. Refuse one rather than follow it with the key.
      redirect: 'error',
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return { ok: true, data: body };
    const code =
      typeof body === 'object' &&
      body !== null &&
      typeof (body as { code?: unknown }).code === 'string'
        ? (body as { code: string }).code
        : null;
    return { ok: false, code };
  }

  return createCaptureHandler({
    rpc,
    fetchPage: (url) => fetchRecipePage(url, { fetch: fetchFn, resolve }),
    // Only event names, function names, and error codes. Never a token,
    // a header, a link, or shared text.
    logError: (event, fields) => console.error(event, fields),
  });
}
