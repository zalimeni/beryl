// Supabase Edge Function: share a recipe link to Beryl from the iPhone
// share sheet (Deno).
//
// The contract and the setup steps are in docs/share-to-beryl.md. All
// request handling is in core/handler.ts, a copy of packages/core (see its
// header). This file only serves the handler. app.ts builds it from the
// environment, fetch, and the name lookup.
//
// Deploy with verify_jwt = false (see supabase/config.toml). The Shortcut
// sends a Beryl device token, not a Supabase JWT, so the gateway check
// would reject every call. The handler checks the token itself.

import { createApp, resolveWithDeno } from './app.ts';

Deno.serve(createApp(Deno.env, fetch, resolveWithDeno));
