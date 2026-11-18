// Supabase Edge Function: the Beryl connector, a remote MCP server for
// Claude (Deno). Read only.
//
// All request handling is in core/, a copy of packages/core/src/connector
// and the few files it needs (see each file's header). This file only serves
// the handler. app.ts builds it from the environment.
//
// Deploy with verify_jwt = false (see supabase/config.toml). Claude's first
// request has no token and must get our 401 with the metadata pointer, not
// the gateway's. The handler verifies every token itself, against the Auth
// server's JWKS.
//
// Reads run as the caller: the publishable key plus the caller's own token,
// so row-level security decides what each person sees. This function never
// reads a secret or service-role key.

import { createApp } from './app.ts';

Deno.serve(createApp(Deno.env, fetch));
