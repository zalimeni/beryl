// Supabase Edge Function: grocery sync with the iOS Shortcut (Deno).
//
// The contract and the deploy steps are in docs/grocery-sync.md. All request
// handling is in core/handler.ts, a copy of packages/core (see its header).
// This file only serves the handler. app.ts builds it from the environment.
//
// Deploy with verify_jwt = false (see supabase/config.toml). The Shortcut
// sends a Beryl device token, not a Supabase JWT, so the gateway check
// would reject every call. The handler checks the token itself.
//
// The secret key is used for one thing: calling the two sync functions
// through PostgREST. service_role holds no rights on the grocery tables;
// the functions run as their owner and check the device token hash.

import { createApp } from './app.ts';

Deno.serve(createApp(Deno.env, fetch));
