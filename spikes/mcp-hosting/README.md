# Spike: MCP server on a Supabase Edge Function

A minimal remote MCP server for issue #3. It runs as a Supabase Edge Function
and uses Supabase Auth's OAuth 2.1 server for sign-in. Findings and the
manual checklist are in [`docs/spikes/mcp-hosting.md`](../../docs/spikes/mcp-hosting.md).

This is throwaway spike code. Do not build on it without review.

## What is here

| Path | Purpose |
| - | - |
| `supabase/functions/mcp/index.ts` | Deno entry point (`Deno.serve`) |
| `supabase/functions/mcp/app.ts` | Runtime-neutral router: public metadata, auth gate, MCP handler |
| `supabase/functions/mcp/auth.ts` | Protected resource metadata and `verifyAccessToken`, the one token check |
| `supabase/functions/mcp/tools.ts` | `ping_context` (read) and `echo_note` (write) |
| `supabase/functions/mcp/config.ts` | Reads environment variables |
| `supabase/functions/mcp/deno.json` | Pins npm packages for Deno and the Edge Runtime |
| `supabase/config.toml` | `verify_jwt = false` and local OAuth server settings |
| `test/mcp.test.ts` | Vitest: drives the server through the MCP protocol under Node |
| `test/deno_smoke_test.ts` | Deno: boots `index.ts` as a process and calls it over HTTP |

The MCP code uses the official TypeScript SDK v2 (`@modelcontextprotocol/server`
2.4.0) and `createMcpHandler`, as the Supabase "Deploy MCP servers" guide does.
It serves Streamable HTTP. Older clients that send `initialize` get the SDK's
stateless fallback, which is what Claude uses today.

## Environment variables

Set these as Edge Function secrets (`supabase secrets set NAME=value`).
Names must not start with `SUPABASE_`; Supabase reserves that prefix.

| Name | Required | Example value (placeholder) | Meaning |
| - | - | - | - |
| `MCP_RESOURCE_URL` | yes | `https://<project-ref>.supabase.co/functions/v1/mcp` | Public MCP URL, exactly as you type it in Claude |
| `MCP_AUTH_ISSUER` | yes | `https://<project-ref>.supabase.co/auth/v1` | Supabase Auth issuer (`iss` claim) |
| `MCP_JWKS_URL` | no | `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` | Signing keys. Defaults to the issuer's JWKS |
| `MCP_TOKEN_AUDIENCE` | no | `authenticated` | Expected `aud` claim. Default `authenticated` |
| `MCP_REQUIRE_CLIENT_ID` | no | `true` | Accept only OAuth-issued tokens. Default `true` |

No secret is needed: the function only reads public signing keys.

## Run the tests

```bash
cd spikes/mcp-hosting
npm ci
npm test            # Vitest protocol test (Node)
npm run typecheck   # tsc over the runtime-neutral code
npm run test:deno   # Deno smoke test of index.ts (needs deno, uses port 8000)
```

Deno can be installed with `npm i -g deno`. Behind a TLS-intercepting proxy,
set `DENO_CERT` to the proxy's CA bundle.

The tests sign their own ES256 tokens with a throwaway key and serve a local
JWKS. They need no Supabase project and no network beyond package downloads.

Deno prints a notice that `request.signal` aborts after a successful response
(legacy behaviour). The SDK only uses the signal to cancel work, so the
notice is harmless here.

## Deploy (owner only)

See the numbered checklist in `docs/spikes/mcp-hosting.md`. In short:
link the project, enable the OAuth 2.1 server and dynamic client
registration, set the secrets above, then `supabase functions deploy mcp`.
