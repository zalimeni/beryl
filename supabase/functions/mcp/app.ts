// Supabase Edge Function: the Beryl connector, a remote MCP server for
// Claude (Deno). Reads recipes, the plan, and the To fix list. Seven write
// tools, each one SQL function that runs as the caller: fix_lines
// (fix_lines_batch), mark_not_ingredient (mark_lines_not_ingredient),
// split_lines (split_ingredient_lines), and create_ingredients
// (create_catalog_ingredients), create_recipe (save_recipe), and
// update_recipe and retitle_recipes (connector_update_recipes).
//
// All request handling is in core/, a copy of packages/core/src/connector
// and the few files it needs (see each file's header). This file builds
// the handler from an environment and a fetch function, so app.test.ts can
// run it with fakes. index.ts only serves it.
//
// Deploy with verify_jwt = false (see supabase/config.toml). Claude's first
// request has no token and must get our 401 with the metadata pointer, not
// the gateway's. The handler verifies every token itself, against the Auth
// server's JWKS.
//
// Reads and the write run as the caller: the publishable key plus the caller's
// own token, so row-level security decides what each person sees. This function never
// reads a secret or service-role key.

import { connectorSettings } from './core/config.ts';
import { createUserDb } from './core/db.ts';
import { createConnectorHandler } from './core/handler.ts';
import { verifyAccessToken } from './core/jwt.ts';
import { createKeyLookup } from './core/keys.ts';
import { createUsageRecorder } from './usage.ts';

/** The part of `Deno.env` this function reads. */
export interface Env {
  get(name: string): string | undefined;
}

/** Build the request handler. Throws when the environment is incomplete. */
export function createApp(
  env: Env,
  fetchFn: typeof fetch,
): (request: Request) => Promise<Response> {
  const settings = connectorSettings((name) => env.get(name));

  const getKey = createKeyLookup({
    fetchJwks: async () => {
      const response = await fetchFn(settings.jwksUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error(`JWKS answered ${response.status}`);
      return response.json();
    },
    nowMs: () => Date.now(),
  });

  // Only event names, tool names, statuses, and error codes. Never a
  // token, a header, an argument, or stored text.
  const logError = (event: string, fields: Record<string, unknown>) => console.error(event, fields);

  // Records the last use for the web app's "Connected to Claude" status. It
  // runs as the person, with a short timeout, and never fails a request.
  const recordUse = createUsageRecorder({
    touch: async (token) => {
      await createUserDb({
        supabaseUrl: settings.supabaseUrl,
        publishableKey: settings.publishableKey,
        accessToken: token,
        fetch: fetchFn,
        timeoutMs: 2_000,
      }).rpc('connector_touch');
    },
    nowMs: () => Date.now(),
    logError,
  });

  const handler = createConnectorHandler({
    config: settings.config,
    verify: async (token) => {
      const claims = await verifyAccessToken(token, {
        issuer: settings.config.issuer,
        audience: 'authenticated',
        nowSeconds: Math.floor(Date.now() / 1000),
        getKey,
      });
      await recordUse(token, claims.userId);
      return claims;
    },
    dbFor: (token) =>
      createUserDb({
        supabaseUrl: settings.supabaseUrl,
        publishableKey: settings.publishableKey,
        accessToken: token,
        fetch: fetchFn,
      }),
    logError,
  });

  return handler;
}
