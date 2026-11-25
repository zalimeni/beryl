// Supabase Edge Function: grocery sync with the iOS Shortcut (Deno).
//
// The contract and the deploy steps are in docs/grocery-sync.md. All request
// handling is in core/handler.ts, a copy of packages/core (see its header).
// This file builds the handler from an environment and a fetch function, so
// app.test.ts can run it with fakes. index.ts only serves it.
//
// Deploy with verify_jwt = false (see supabase/config.toml). The Shortcut
// sends a Beryl device token, not a Supabase JWT, so the gateway check
// would reject every call. The handler checks the token itself.
//
// The secret key is used for one thing: calling the two sync functions
// through PostgREST. service_role holds no rights on the grocery tables;
// the functions run as their owner and check the device token hash.

import { createGrocerySyncHandler, type RpcResult, type SyncFunction } from './core/handler.ts';

/** The part of `Deno.env` this function reads. */
export interface Env {
  get(name: string): string | undefined;
}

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

/**
 * The web app's base URL from `BERYL_APP_URL`, with no trailing slash, or
 * null when it is not set or is not an http(s) address. Without it the v2
 * pull returns paths instead of full URLs. Logs one warning, never the value.
 */
function appUrl(env: Env): string | null {
  const raw = env.get('BERYL_APP_URL')?.trim() ?? '';
  let valid = false;
  try {
    valid = ['http:', 'https:'].includes(new URL(raw).protocol);
  } catch {
    valid = false;
  }
  if (!valid) {
    console.warn(
      'grocery-sync: BERYL_APP_URL is missing or not an http(s) URL; the v2 pull returns paths',
    );
    return null;
  }
  return raw.replace(/\/+$/, '');
}

/** Build the request handler. Throws when the environment has no URL or key. */
export function createApp(
  env: Env,
  fetchFn: typeof fetch,
): (request: Request) => Promise<Response> {
  const baseUrl = supabaseUrl(env);
  const key = secretKey(env);
  const appBase = appUrl(env);
  // New secret keys go on the apikey header only. A legacy key is a JWT, and
  // PostgREST reads the role from the Authorization header.
  const authHeaders: Record<string, string> = key.startsWith('sb_')
    ? { apikey: key }
    : { apikey: key, authorization: `Bearer ${key}` };

  async function rpc(fn: SyncFunction, args: Record<string, unknown>): Promise<RpcResult> {
    const response = await fetchFn(`${baseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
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

  const handler = createGrocerySyncHandler({
    rpc,
    now: () => new Date(),
    appUrl: appBase,
    // Only event names, function names, and error codes. Never a token,
    // a header, or item text.
    logError: (event, fields) => console.error(event, fields),
  });

  return handler;
}
