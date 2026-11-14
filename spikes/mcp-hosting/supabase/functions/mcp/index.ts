// Supabase Edge Function entry point (Deno).
//
// Deploy with verify_jwt = false (see supabase/config.toml). The gateway
// check would reject the public discovery request, and this function
// verifies tokens itself.

import { createRemoteJWKSet } from "jose";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig((name) => Deno.env.get(name));
// jose caches the key set and refetches on an unknown key id, so signing
// key rotation works without a redeploy.
const keys = createRemoteJWKSet(config.jwksUrl, { timeoutDuration: 3000 });
const app = createApp(config, keys);

Deno.serve(app.fetch);
