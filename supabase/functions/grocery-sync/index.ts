// Supabase Edge Function: grocery sync with the iOS Shortcut (Deno).
//
// The contract and the deploy steps are in docs/grocery-sync.md. All request
// handling is in core/handler.ts, a copy of packages/core (see its header).
// This file only reads the environment and calls the database.
//
// Deploy with verify_jwt = false (see supabase/config.toml). The Shortcut
// sends a Beryl device token, not a Supabase JWT, so the gateway check
// would reject every call. The handler checks the token itself.
//
// The secret key is used for one thing: calling the two sync functions
// through PostgREST. service_role holds no rights on the grocery tables;
// the functions run as their owner and check the device token hash.

import { createGrocerySyncHandler, type RpcResult, type SyncFunction } from './core/handler.ts';

/** The secret key: a new-style secret key if there is one, else the legacy key. */
function secretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) {
    const parsed: unknown = JSON.parse(keys);
    const value = (parsed as Record<string, unknown>)['default'];
    if (typeof value === 'string' && value !== '') return value;
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  throw new Error('no Supabase secret key in the environment');
}

function supabaseUrl(): string {
  const url = Deno.env.get('SUPABASE_URL');
  if (!url) throw new Error('SUPABASE_URL is not set');
  return url.replace(/\/+$/, '');
}

const baseUrl = supabaseUrl();
const key = secretKey();
// New secret keys go on the apikey header only. A legacy key is a JWT, and
// PostgREST reads the role from the Authorization header.
const authHeaders: Record<string, string> = key.startsWith('sb_')
  ? { apikey: key }
  : { apikey: key, authorization: `Bearer ${key}` };

async function rpc(fn: SyncFunction, args: Record<string, unknown>): Promise<RpcResult> {
  const response = await fetch(`${baseUrl}/rest/v1/rpc/${fn}`, {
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
  // Only event names, function names, and error codes. Never a token,
  // a header, or item text.
  logError: (event, fields) => console.error(event, fields),
});

Deno.serve(handler);
