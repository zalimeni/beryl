// Supabase Edge Function: the Beryl connector, a remote MCP server for
// Claude (Deno). Read only.
//
// All request handling is in core/, a copy of packages/core/src/connector
// and the few files it needs (see each file's header). This file only reads
// the environment and wires in `fetch`, the clock, and logging.
//
// Deploy with verify_jwt = false (see supabase/config.toml). Claude's first
// request has no token and must get our 401 with the metadata pointer, not
// the gateway's. The handler verifies every token itself, against the Auth
// server's JWKS.
//
// Reads run as the caller: the publishable key plus the caller's own token,
// so row-level security decides what each person sees. This function never
// reads a secret or service-role key.

import { connectorSettings } from './core/config.ts';
import { createUserDb } from './core/db.ts';
import { createConnectorHandler } from './core/handler.ts';
import { verifyAccessToken } from './core/jwt.ts';
import { createKeyLookup } from './core/keys.ts';

const settings = connectorSettings((name) => Deno.env.get(name));

const getKey = createKeyLookup({
  fetchJwks: async () => {
    const response = await fetch(settings.jwksUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`JWKS answered ${response.status}`);
    return response.json();
  },
  nowMs: () => Date.now(),
});

const handler = createConnectorHandler({
  config: settings.config,
  verify: (token) =>
    verifyAccessToken(token, {
      issuer: settings.config.issuer,
      audience: 'authenticated',
      nowSeconds: Math.floor(Date.now() / 1000),
      getKey,
    }),
  dbFor: (token) =>
    createUserDb({
      supabaseUrl: settings.supabaseUrl,
      publishableKey: settings.publishableKey,
      accessToken: token,
      fetch,
    }),
  // Only event names, tool names, statuses, and error codes. Never a
  // token, a header, an argument, or stored text.
  logError: (event, fields) => console.error(event, fields),
});

Deno.serve(handler);
