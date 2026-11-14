# Spike: host the MCP server on Supabase Edge Functions

Issue: #3. Date of research: 2026-11-14. Prototype: [`spikes/mcp-hosting/`](../../spikes/mcp-hosting/).

## Summary

- **Host:** a Supabase Edge Function fits. Supabase documents this exact setup, and its
  limits are wide enough for Beryl's tools.
- **Sign-in:** use the Supabase Auth OAuth 2.1 server (beta) as the authorization server.
  Claude registers itself through dynamic client registration. Our Vercel web app hosts
  the consent page. The Edge Function only checks tokens. We write no authorization
  server code.
- **Unattended runs:** should work, because Claude refreshes tokens on its own servers and
  Supabase refresh tokens do not expire by default. This is not verified live.
- **Fallback:** the same handler code runs on a Vercel function with no changes.

Nobody has tested this against a live Supabase project or a live Claude connector yet.
The owner checklist at the end covers that.

How to read the labels:

- **Docs** means a primary source states it.
- **Inferred** means it follows from the docs but no source says it directly.
- **Unverified** means nobody has checked it. Each unverified claim carries that label.

## Questions

1. Can a Supabase Edge Function host a remote MCP server that Claude custom connectors
   accept? Which transport? Is SSE still needed?
2. Which authentication does a Claude custom connector support and need today? How do we
   tie it to a Supabase Auth user? What is the least code that is still safe?
3. Does the sign-in survive for unattended scheduled-task runs?
4. Which Edge Function limits matter? How does JWT verification interact with public
   discovery endpoints?
5. If Edge Functions do not fit, how does a Vercel function compare?

## Findings

### 1. Hosting and transport

- Claude wants Streamable HTTP for remote servers. It still supports the old HTTP+SSE
  transport, but that transport is being deprecated [C2]. A URL that ends in `/sse` selects
  SSE in the connector dialog. Any other URL uses Streamable HTTP [C3]. **We do not need
  SSE.** (Docs)
- MCP specification 2026-07-28 is the latest revision. It removes sessions and the
  `initialize` handshake, and it marks HTTP+SSE as Deprecated [M1]. Claude lists
  authorization specs up to 2025-11-25 [C2], so Claude probably still sends the 2025-style
  `initialize` (inferred). The official TypeScript SDK v2 (`@modelcontextprotocol/server`
  2.4.0, published 2026-10-23 [N1]) serves both styles from one handler. The prototype
  tests the 2025 style. (Docs for the SDK; inferred for Claude)
- Supabase documents MCP servers on Edge Functions. Its guide uses the official SDK's
  `createMcpHandler` over Streamable HTTP. It builds a fresh server per request because
  Edge Functions keep no state [S1]. The guide lists Claude ("Settings > Connectors > Add
  custom connector") as a client [S1]. (Docs)
- Claude does not support sampling or resource subscriptions [C2]. Edge Functions cannot
  do sampling either [S1]. Beryl needs neither. (Docs)
- Claude allows about 150,000 characters per tool result and 240 seconds per tool call
  on claude.ai and Desktop [C2]. (Docs)

**Answer:** yes. Edge Functions can host the server over Streamable HTTP. SSE is not needed.
Confidence: docs, but not tested live.

### 2. Authentication

**What Claude supports** [C1, C3, C4] (Docs):

| Topic | What Claude does |
| - | - |
| Types | OAuth per user (`oauth_dcr`, `oauth_cimd`), no auth, or a static header (beta) |
| Client identity | Uses a Client ID Metadata Document (CIMD) only if the authorization server metadata has `client_id_metadata_document_supported: true` and `"none"` in `token_endpoint_auth_methods_supported`. Otherwise it falls back to dynamic client registration (DCR). You can also enter your own client ID. |
| Start of sign-in | Needs an HTTP `401` with `WWW-Authenticate: Bearer resource_metadata="..."`. It ignores that header on a `200`. |
| Resource metadata | The `resource` field must equal the MCP URL exactly, path included. Claude uses only the first entry in `authorization_servers`. The metadata URL can sit on any HTTPS path, which helps on platforms that cannot serve `/.well-known/` at the root. |
| Authorization server metadata | RFC 8414 or OpenID Connect discovery, reachable from Anthropic's egress range `160.79.104.0/21`. |
| PKCE | Always S256. The server should advertise `code_challenge_methods_supported: ["S256"]`. |
| Redirect URI | `https://claude.ai/api/mcp/auth_callback` for web, Desktop, mobile and Cowork. Claude Code uses a loopback redirect on any port. |
| Token endpoint | Must accept `application/x-www-form-urlencoded`. Must answer within 10 seconds (30 seconds for refresh). |
| Refresh | Claude refreshes on a `401`, and up to five minutes before the stored expiry. A dead refresh token must return `invalid_grant`. Public clients must get rotated refresh tokens. |
| Scopes | Taken from the `401` challenge, or else from `scopes_supported` in the resource metadata. Claude adds `offline_access` only if the server lists it. |
| Not supported | Machine-to-machine `client_credentials`. |
| Static token | The `static_headers` type is beta for a limited set of organizations. It is one credential for everyone in the organization, so it cannot identify a user. |

The static-token option does not fit Beryl. Each call must run as a specific user so that
row-level security (RLS) applies, and on a Pro plan the option may not appear at all.

**What Supabase Auth offers** (Docs unless marked):

- The OAuth 2.1 server is in beta and on all plans. It costs nothing extra. Users count
  toward monthly active users [S4].
- It supports the authorization code flow with PKCE, refresh tokens, dynamic client
  registration, OIDC discovery and a JWKS endpoint [S3, S4].
- Supabase does not host the consent page. Our web app hosts it, at a path we set
  (for example `/oauth/consent`). Supabase offers a ready-made consent block for Next.js
  and React [S1, S4].
- Access tokens are normal Supabase JWTs with `sub`, `role`, `client_id`, `aud:
  "authenticated"` and `iss` set to the project's Auth URL. RLS applies to them as it does
  to any user session [S3, S5, S6].
- Discovery lives at `https://<project-ref>.supabase.co/.well-known/oauth-authorization-server/auth/v1`
  and `https://<project-ref>.supabase.co/auth/v1/.well-known/openid-configuration` [S4].
- The docs do not say whether Supabase advertises CIMD. So Claude will probably use DCR
  (inferred). DCR lets any client register, but each user must still sign in to Beryl
  and approve on our consent page [S2].
- MCP token checks need asymmetric signing keys (ES256 or RS256). Legacy HS256 projects
  must switch first [S1].
- The docs do not say whether Supabase accepts the RFC 8707 `resource` parameter that MCP
  clients send (unverified). Supabase lists Claude as a working client [S1], which
  suggests it is accepted.

**Least code that is still safe.** Supabase Auth acts as the whole authorization server:
registration, sign-in, consent, tokens, refresh and revocation. We write only:

1. The resource-server part in the Edge Function. It serves the protected resource
   metadata, returns `401` with the pointer, and checks each token's signature (JWKS),
   issuer, audience, expiry and `client_id`. In the prototype this is about 100 lines
   (`auth.ts`, `config.ts`, `app.ts`).
2. A consent page in the Vercel app, built from Supabase's consent block.
3. RLS policies that check the user's Beryl role. The JWT `role` claim is the Postgres role
   (`authenticated`), not our app role. Keep admin, editor and groceries in a table and
   check it in RLS. A Custom Access Token Hook can add the app role as a claim if needed [S6].

Supabase also ships `@supabase/server` middleware (`withOAuthProtectedResource`,
`withSupabase`) that does step 1 in a few lines [S1]. The prototype uses the MCP SDK's
`requireBearerAuth` and its own `verifyAccessToken` instead. That keeps the `resource` URL
explicit, which Claude matches exactly. It also makes the check easy to unit test. Either
choice is fine. We can revisit it when we build the real server.

**Gaps against the MCP specification** (Docs for the rule; inferred for the gap):

- The specification says a server must accept only tokens issued for it as the audience
  [M2]. Supabase tokens carry `aud: "authenticated"` for every client of the project.
  The prototype accepts only tokens that carry a `client_id` (OAuth-issued ones), not plain
  web-session tokens. A Custom Access Token Hook could set a per-resource `aud` [S6]. We
  have not tested whether PostgREST still accepts tokens after that change (unverified).
  For a family app with one project, we accept this gap.
- Tools will reuse the caller's token to query Supabase so that RLS applies. That is
  Supabase's documented pattern [S1]. The specification warns against passing tokens on to
  other services [M2], but here the token goes back to the project that issued it, so we
  treat it as the same resource (inferred).

**Answer:** Claude needs OAuth with PKCE S256, CIMD or DCR, a `401` with a
`resource_metadata` pointer, the `claude.ai` redirect URI, and refresh with rotation. The
Supabase Auth OAuth 2.1 server provides all of this. We build only the token check, the
consent page and RLS. Confidence: docs for each side. The two sides have not been tested
together.

### 3. Unattended scheduled-task runs

- Claude stores the tokens and refreshes them itself, on a `401` or shortly before expiry
  [C1]. This happens on Anthropic's servers, so a scheduled run needs no person present
  (inferred).
- Supabase access tokens last 1 hour by default (`expires_in: 3600`) [S5, S7]. Refresh
  tokens never expire, but each works only once. A 10-second reuse window covers
  near-simultaneous refreshes [S7]. Reusing an old token outside that window revokes the
  whole session [S7].
- On the Pro plan, settings can end sessions: a time-box, an inactivity timeout, and
  single session per user [S7]. **Leave all three off.** A single-session rule would likely
  end Claude's session whenever the user signs in to the web app (unverified).
  An inactivity timeout shorter than the gap between runs would end it too (inferred).
- Revoking a grant deletes all of that client's refresh tokens at once [S5]. After that the
  user must reconnect in Claude.
- Cowork scheduled tasks run on remote servers on all paid plans, Pro included, and can use
  the same connectors as normal tasks [C5]. The help page does not explain what "Always
  allow" does in an unattended run, or what happens when a connector needs sign-in again.
  (Docs are silent.)
- Claude Code's cloud scheduled tasks include your claude.ai connectors and send their
  traffic through Anthropic's servers [C6]. Cowork tasks likely work the same way
  (inferred).
- A public bug report says connectors were missing from cloud scheduled-task runs in
  Claude Code [G1]. Its current status is unclear. (Unverified for our setup)

**Answer:** it should survive, as long as we leave session limits off and the user does
not revoke the grant. Confidence: inferred. This is the most important thing to check live.

### 4. Edge Function limits

From [S8] unless marked (Docs):

| Limit | Value | Effect on Beryl |
| - | - | - |
| Wall clock per worker | 150 s Free, 400 s paid | Fine. Tools should answer in seconds. |
| Request idle timeout | 150 s, then `504` | Lower than Claude's 240 s tool timeout [C2], so tools must answer within 150 s. |
| CPU time per request | 2 s (async I/O excluded) | ES256 checks and small queries use far less (inferred). Avoid heavy work in a tool. |
| Memory | 256 MB | Fine. |
| Bundle size | 20 MB (CLI) or 5 MB (dashboard/API) | Fine. The SDK, zod and jose are small. |
| Request body size | Not documented | The MCP SDK caps bodies at 4 MiB by default [N1]. Real-world limit unverified. |
| HTML responses | `text/html` is rewritten to `text/plain` without a custom domain | The consent page cannot live in an Edge Function. Put it on Vercel. |
| Secrets | Names must not start with `SUPABASE_` | The prototype uses `MCP_*` names. |

**Cold start:** Supabase reports boot times of about 25 to 83 ms for sample functions
with npm modules, after a 2024 runtime change [S9, dated 2024-09-12]. The architecture page
says cold starts take "milliseconds" [S10]. There is no guarantee. Function logs show
`booted` events with timings [S11]. We have not measured this function (unverified). The
discovery request must also answer within Claude's 10-second limit [C1]. A cold start
should fit easily (inferred).

**JWT verification and public discovery:** by default the gateway rejects any request
without a valid JWT. We must set `verify_jwt = false` for the MCP function. Otherwise the
gateway blocks Claude's first request, which has no token, before our code can send the
`401` with the metadata pointer [S1, S12]. The function then checks tokens itself. Supabase
also warns that the gateway check can break when signing keys rotate [S13]. That is another
reason to check tokens in code, against the JWKS. Edge Functions only route under
`/functions/v1/<name>`, so the metadata document sits at
`/functions/v1/mcp/oauth-protected-resource`. The `401` points to it, which Claude supports
[C1].

### 5. Vercel function as fallback

Edge Functions fit, so this is only a fallback. From [V1, V2] (Docs):

| | Supabase Edge Function | Vercel function |
| - | - | - |
| Max duration | 150 s idle, 400 s wall clock (paid) | 300 s default, up to 800 s on Pro |
| CPU | 2 s per request | Billed by active CPU; no 2 s cap stated |
| Body size | Not documented | 4.5 MB |
| `/.well-known/` at root | No | Yes, so Claude's fallback probing would also work |
| MCP tooling | Official SDK, documented by Supabase | `mcp-handler` with `withMcpAuth`. It checks tokens but does not issue them, so it still needs Supabase Auth. |
| Cold start | Milliseconds (Supabase claim) | Not stated as a number; Fluid compute shares instances |
| Data path | Same network as the database | One more hop to Supabase |

The prototype handler is a plain `Request` to `Response` function. Moving it means a
small Vercel route file that calls `createApp(...).fetch`. Supabase says the same pipeline
runs on any fetch-style runtime if you pass the public URLs explicitly [S1]. The
prototype already does that.

## Recommendation

- **Host:** Supabase Edge Function `mcp`, with `verify_jwt = false`.
- **Authorization server:** Supabase Auth OAuth 2.1 server, with dynamic client
  registration turned on and asymmetric JWT signing keys.
- **Consent page:** `/oauth/consent` in the Vercel web app. Set the Supabase Auth Site URL
  to the web app origin. The page shows the client name and the redirect URI host. It
  should refuse redirect hosts other than `claude.ai` and loopback addresses.
- **Resource server:** the function serves the protected resource metadata, returns `401`
  with the pointer, and checks every token in `verifyAccessToken`.
- **Data access:** tools query through a Supabase client built with the caller's token,
  so RLS enforces admin, editor and groceries roles.
- **Hardening:** turn off public sign-ups so only family accounts exist. Keep session
  time-box, inactivity timeout and single-session rules off. Add a "connected apps" page
  that lists and revokes grants [S5].

## Sign-in flow

1. The user adds the connector in Claude with the MCP URL.
2. Claude sends `initialize` with no token. The function returns `401` and
   `WWW-Authenticate: Bearer resource_metadata=".../functions/v1/mcp/oauth-protected-resource"`.
3. Claude reads that document. It names Supabase Auth (`.../auth/v1`) as the authorization
   server.
4. Claude reads Supabase Auth's discovery metadata.
5. Claude registers itself through DCR, with redirect URI
   `https://claude.ai/api/mcp/auth_callback`. (It would use CIMD instead if Supabase
   advertised it.)
6. Claude opens Supabase's authorize endpoint in the browser, with a PKCE S256 challenge.
7. Supabase sends the user to the consent page on Vercel. The user signs in to Beryl and
   approves.
8. Supabase redirects to Claude's callback with a code. Claude swaps the code for an access
   token (about 1 hour) and a refresh token.
9. Claude calls the MCP endpoint with `Authorization: Bearer <token>`. The function checks
   the token and runs the tool as that user.
10. Later, when the token is close to expiry or a call gets `401`, Claude refreshes it.
    Supabase rotates the refresh token. A scheduled run follows the same path with no
    person present.

## What the prototype proves

Commands, run from `spikes/mcp-hosting`:

- `npm test` runs 13 Vitest tests under Node. They all pass.
- `npm run test:deno` runs 1 Deno smoke test (Deno 2.9.6). It passes.
- `npm run typecheck` runs `tsc`, which reports no errors. `deno check index.ts` also passes.

It proves:

- The server speaks MCP over Streamable HTTP with the official SDK v2. The official client
  initializes, lists tools, and calls both tools. A raw `initialize` works at protocol
  versions 2025-06-18 and 2025-11-25.
- An unauthenticated `initialize` or `tools/call` gets `401` with a correct
  `resource_metadata` pointer. The metadata document is public and its `resource` matches
  the configured URL exactly.
- `verifyAccessToken` rejects expired tokens, the wrong issuer, the wrong audience, tokens
  without `client_id`, tokens signed by another key, and tokens that are not JWTs.
- The caller's user ID and client ID reach the tools.
- `echo_note` rejects empty, too-long, and control-character input as tool errors.
- The real Deno entry point (`index.ts`) boots under Deno with `npm:` imports, fetches a
  JWKS over HTTP, and serves the same flow.

It does **not** prove:

- That Claude accepts the connector, or that sign-in works end to end.
- That Supabase's real tokens have exactly the claims we check (`client_id`, `scope`,
  `iss`).
- That Supabase accepts Claude's DCR request and `resource` parameter.
- That the Supabase Edge Runtime behaves like local Deno, including the request path the
  function sees and the cold start time.
- That refresh works for unattended scheduled runs, or what "Always allow" does there.
- That RLS by role works. The spike tools do not touch the database.
- Anything about the consent page. The spike has none.

## Manual verification checklist (owner)

Use a test account and a non-production project if possible. Do not paste tokens into
issues or chat.

1. In the Supabase dashboard, check that JWT signing keys are asymmetric (ES256 or RS256).
   Switch if the project still uses the legacy secret.
2. Turn on the OAuth 2.1 server under Authentication > OAuth Server. Turn on dynamic client
   registration. Set the authorization path to `/oauth/consent`.
3. Set the Auth Site URL to the Vercel web app origin. Deploy a consent page at
   `/oauth/consent` (Supabase's OAuth Consent block is the quickest way).
4. Make sure the session time-box, inactivity timeout, and single-session-per-user
   settings are off.
5. From `spikes/mcp-hosting`, run `supabase link --project-ref <your-project-ref>`.
6. Set secrets: `supabase secrets set MCP_RESOURCE_URL=https://<project-ref>.supabase.co/functions/v1/mcp MCP_AUTH_ISSUER=https://<project-ref>.supabase.co/auth/v1`.
7. Deploy: `supabase functions deploy mcp --no-verify-jwt` (or push `config.toml` first).
8. Check with curl from any machine:
   - `POST` to the MCP URL with no token returns `401` and a `www-authenticate` header with
     `resource_metadata`.
   - `GET <MCP URL>/oauth-protected-resource` returns JSON whose `resource` equals the MCP
     URL exactly.
   - The `issuer` in `https://<project-ref>.supabase.co/auth/v1/.well-known/oauth-authorization-server`
     equals `authorization_servers[0]`. Note whether it lists `registration_endpoint`,
     `code_challenge_methods_supported`, and `client_id_metadata_document_supported`.
9. In Claude, go to Customize > Connectors > Add > Add custom connector. Enter a name and
   the MCP URL. Keep the options marked Detected. If Claude offers "Use Claude's published
   identity" and sign-in fails, try "Register automatically".
10. Click Connect, sign in on the consent page, and approve.
11. In a chat, ask Claude to call `ping_context`. Check that the reply shows your user ID
    and a non-empty client ID. Then ask it to call `echo_note` with a short note. Then ask
    it to call `echo_note` with an empty note and check that Claude reports a tool error.
12. In the function logs, note the `booted` time for the first call and the time of a warm
    call.
13. In the connector's tool settings, set both tools to "Always allow".
14. Create a Cowork scheduled task that calls both tools. Click Run now. Check that the
    run finishes without asking for approval.
15. Wait more than one hour (longer than the access token lifetime). Run the task again.
    Check that it still works. In the function logs, look for a `401` followed by a
    successful call. That shows Claude refreshed the token.
16. Optional faster check: lower the JWT expiry to 5 minutes, repeat step 15 after 10
    minutes, then restore the old value.
17. Leave the connector unused for more than a day, then run the task again.
18. Sign in to the Beryl web app on another device, then run the task again. This checks
    that a web sign-in does not end Claude's session.
19. Revoke the grant through the grant API or a "connected apps" page. Run the task again.
    Check that it fails cleanly and Claude asks you to reconnect.
20. Record the results in issue #3 and tick its "Done when" boxes.

## Open risks

- The Supabase OAuth 2.1 server is beta. Behaviour may change.
- The Supabase plus Claude pairing is documented by Supabase but not tested by us.
  Details like the `resource` parameter or CIMD support could break sign-in (unverified).
- Connectors in cloud scheduled tasks have had public bug reports [G1] (unverified for
  Cowork).
- Tokens are not audience-bound to the MCP server (see section 2).
- Open DCR lets anyone register a client. Sign-in and consent still protect data, so keep
  public sign-ups off.
- The 150-second idle timeout limits any slow tool, such as a large analysis. Split such
  work or move it to a background job.

## Sources

All pages were read on 2026-11-14. Most pages show no "last updated" date. The table notes
a date only where a page states one.

| Ref | Source | URL |
| - | - | - |
| C1 | Claude Docs: Authentication for connectors | https://claude.com/docs/connectors/building/authentication |
| C2 | Claude Docs: Build an MCP server for Claude | https://claude.com/docs/connectors/building |
| C3 | Claude Docs: Add a connector that isn't in the directory | https://claude.com/docs/connectors/custom/add-unlisted |
| C4 | Claude Docs: Lazy authentication | https://claude.com/docs/connectors/building/lazy-authentication |
| C5 | Claude Help Center: Schedule recurring tasks in Claude Cowork | https://support.claude.com/en/articles/13854387 |
| C6 | Claude Code Docs: Cloud scheduled tasks | https://code.claude.com/docs/en/routines |
| G1 | GitHub issue: Cloud scheduled task connectors not injected into runtime | https://github.com/anthropics/claude-code/issues/42033 |
| M1 | MCP specification 2026-07-28: Key changes | https://modelcontextprotocol.io/specification/2026-07-28/changelog |
| M2 | MCP specification 2026-07-28: Authorization | https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization |
| N1 | npm: `@modelcontextprotocol/server` 2.4.0 (published 2026-10-23) and its type definitions | https://www.npmjs.com/package/@modelcontextprotocol/server |
| S1 | Supabase Docs: Deploy MCP servers | https://supabase.com/docs/guides/ai-tools/byo-mcp |
| S2 | Supabase Docs: MCP authentication | https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication |
| S3 | Supabase Docs: OAuth 2.1 Server | https://supabase.com/docs/guides/auth/oauth-server |
| S4 | Supabase Docs: OAuth 2.1 Server, getting started | https://supabase.com/docs/guides/auth/oauth-server/getting-started |
| S5 | Supabase Docs: OAuth flows | https://supabase.com/docs/guides/auth/oauth-server/oauth-flows |
| S6 | Supabase Docs: Token security and RLS | https://supabase.com/docs/guides/auth/oauth-server/token-security |
| S7 | Supabase Docs: User sessions | https://supabase.com/docs/guides/auth/sessions |
| S8 | Supabase Docs: Edge Functions limits | https://supabase.com/docs/guides/functions/limits |
| S9 | Supabase Blog: Edge Functions are now 2x smaller and boot 3x faster (2024-09-12) | https://supabase.com/blog/edge-functions-faster-smaller |
| S10 | Supabase Docs: Edge Functions architecture | https://supabase.com/docs/guides/functions/architecture |
| S11 | Supabase KB: Edge Function takes too long to respond | https://supabase.com/docs/guides/troubleshooting/edge-function-takes-too-long-to-respond |
| S12 | Supabase Docs: Function configuration | https://supabase.com/docs/guides/functions/function-configuration |
| S13 | Supabase Docs: JWT signing keys | https://supabase.com/docs/guides/auth/signing-keys |
| V1 | Vercel Docs: Deploy MCP servers to Vercel | https://vercel.com/docs/mcp/deploy-mcp-servers-to-vercel |
| V2 | Vercel Docs: Functions limitations | https://vercel.com/docs/functions/limitations |

Where sources conflict or are silent:

- Claude prefers CIMD. The MCP specification now deprecates DCR [M1]. Supabase documents
  only DCR. The result is DCR for now.
- The specification wants audience-bound tokens [M2]. Supabase documents `aud:
  "authenticated"` for all clients [S6].
- No Supabase page gives an Edge Function request body limit.
- No Claude page says what happens to "Always allow" tools, or to a connector that needs
  sign-in again, during an unattended scheduled run.
