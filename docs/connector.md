# Connector sign-in and the consent page

The Claude connector signs in to Beryl through the Supabase Auth OAuth 2.1 server. Supabase does the OAuth work: client registration, codes, tokens, refresh, and revocation. Beryl hosts only the consent page, at `/oauth/consent`. The design is in [spikes/mcp-hosting.md](spikes/mcp-hosting.md). The MCP server itself comes in later issues.

## The flow

1. Claude registers itself with Supabase through dynamic client registration. Its callback is `https://claude.ai/api/mcp/auth_callback`.
2. Claude opens Supabase's authorize endpoint. Supabase checks the client, the callback, and PKCE.
3. Supabase sends the browser to `<Site URL>/oauth/consent?authorization_id=<id>`.
4. A signed-out person goes to `/sign-in` and comes back to the same consent request afterwards.
5. The page checks that the person is a household member. Then it asks Supabase for the request: the app's name, its callback, and the scopes.
6. The person presses Approve or Deny. A server action sends the choice to Supabase.
7. Supabase answers with a URL. The action sends the browser there: the callback with a code after Approve, or with `error=access_denied` after Deny.

If the person approved the same app before, Supabase answers step 5 with a redirect that already carries a code. The page follows it without asking again, after the same checks.

## Who may approve

Any household member: admin, editor, or groceries. The connector acts as that person, and row-level security limits it to what their role may do. A signed-in person with no member row sees "No access" and can approve nothing. The rule is `CONSENT_ROLES` in `apps/web/lib/auth/consent.ts`.

## Safety checks

The pure checks are in `apps/web/lib/auth/consent.ts`. The page is `apps/web/app/oauth/consent/page.tsx` and the action is `actions.ts` beside it.

- **Open redirect.** The app never redirects to a URL from the query string. It redirects only to a `redirect_url` that Supabase returned. That URL must use an allowed callback: `https://claude.ai` (default port) or `http://localhost` or `http://127.0.0.1` on any port, for Claude Code. It must also have the same origin and path as the callback Supabase showed on the page. Approve is refused before Supabase issues a code if the callback is not allowed. Dynamic registration lets anyone register a client with any callback, so this list matters.
- **The authorization id.** It must be 8 to 128 letters, digits, `_` or `-`. supabase-js puts it in a URL path, so `../` and `?` are refused. A repeated parameter is refused.
- **Non-members.** Membership is checked before any call to Supabase's OAuth API, so a non-member cannot trigger an earlier approval's redirect. The action checks again, whatever the page showed. It also checks that the request belongs to the signed-in user.
- **CSRF.** Approve and Deny are server actions, which accept only POST. Next.js refuses an action whose `Origin` does not match the host. The session cookie is `SameSite=Lax`.
- **Tokens.** The page and the action never see a token. They never log the authorization id or the redirect URL, which carries the code. Logs hold only Supabase's error code and status. The page sets `Referrer-Policy: no-referrer`, so the id does not leak to the next site.
- **Clickjacking.** Every route sends `X-Frame-Options: DENY`, and the CSP has `frame-ancestors 'none'`.
- **CSP.** `form-action` allows the same callback origins, so a form post without JavaScript can follow the redirect once the policy is enforced. See [security.md](security.md).
- **The app's name.** The app chooses its own name when it registers, and nobody checks it. The page says so, and shows the callback host beside it.

## Supabase Auth settings

The owner sets these in the Supabase dashboard. Never commit real values to the repo.

| Where                                                        | Setting                     | Value                                                                |
| ------------------------------------------------------------ | --------------------------- | -------------------------------------------------------------------- |
| Project Settings, JWT Keys (or Authentication, Signing Keys) | Signing keys                | Asymmetric (ES256 or RS256) current key, not the legacy HS256 secret |
| Authentication, OAuth Server                                 | OAuth 2.1 server            | On                                                                   |
| Authentication, OAuth Server                                 | Dynamic client registration | On                                                                   |
| Authentication, OAuth Server                                 | Authorization Path          | `/oauth/consent`                                                     |
| Authentication, URL Configuration                            | Site URL                    | `<your-production-url>`, the web app origin with no path             |
| Authentication, Sign In / Providers                          | Allow new users to sign up  | Off                                                                  |
| Authentication, Sign In / Providers                          | Anonymous sign-ins          | Off                                                                  |
| Authentication, Sessions                                     | Time-box user sessions      | Off (0, never)                                                       |
| Authentication, Sessions                                     | Inactivity timeout          | Off (0, never)                                                       |
| Authentication, Sessions                                     | Single session per user     | Off                                                                  |

Why:

- Supabase joins the Site URL and the Authorization Path to make the consent page URL. A Site URL with a path, or pointing at a preview deployment, sends people to the wrong page.
- Supabase recommends asymmetric keys for OAuth, and ID tokens need them. The MCP server will check tokens against the JWKS.
- Claude registers itself. Without dynamic registration it cannot connect.
- Claude refreshes tokens on its own servers for scheduled runs. A session time-box, an inactivity timeout, or a single-session rule could end its session.
- Sign-up stays off, so only accounts the owner created can sign in and approve.

Dashboard labels change now and then. If a label differs, look for the setting with the same meaning.

## Owner steps

1. **Signing keys.** In the Supabase dashboard, open the JWT signing keys page. If the current key is the legacy HS256 secret, create an ES256 (or RS256) standby key and rotate to it. Follow Supabase's [JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys) guide. The web app needs no change: it uses `getClaims()`.
2. **Site URL.** Open Authentication, then URL Configuration. Check that the Site URL is the production web app origin, with no path and no trailing slash.
3. **OAuth server.** Open Authentication, then OAuth Server. Turn on the OAuth 2.1 server. Set the Authorization Path to `/oauth/consent`. Turn on dynamic client registration. Save.
4. **Sign-up.** Check that "Allow new users to sign up" and anonymous sign-ins are both off.
5. **Sessions.** Open Authentication, then Sessions. Check that the time-box, the inactivity timeout, and single session per user are all off.
6. **Discovery check.** Open `https://<project-ref>.supabase.co/.well-known/oauth-authorization-server/auth/v1` in a browser. It should list an `authorization_endpoint`, a `token_endpoint`, a `registration_endpoint`, and `S256` under `code_challenge_methods_supported`.
7. **Deploy** this pull request's preview or production build, so `/oauth/consent` exists at the Site URL.
8. **Run the connector checklist** in [spikes/mcp-hosting.md](spikes/mcp-hosting.md#manual-verification-checklist-owner), and the checks below. Record the results on issue #3. Never paste tokens, codes, or authorization ids into issues or chat.

## Manual checks

Until the MCP server exists, the spike's prototype function is the connector to test with.

1. Signed out, start a connector sign-in from Claude. The browser should reach `/sign-in`. After signing in, it should return to `/oauth/consent` with the same request.
2. The page should show the app's name, `claude.ai` as the host it sends you back to, your email, and the scopes.
3. Press Deny. Claude should report that the sign-in was refused or cancelled. The browser should land on `claude.ai`.
4. Start again and press Approve. Claude should finish connecting.
5. Signed in as an account with no member row, open a fresh consent link. The page should say "No access", and Claude should not connect.
6. Open `/oauth/consent?authorization_id=../x`. The page should say the request is not valid.
7. In the browser console, check for CSP report-only messages on the consent page and after Approve.

## Sources

Read on 2026-11-18.

- Supabase Docs: [OAuth 2.1 Server, getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started) (dashboard settings, Authorization Path plus Site URL, the `authorization_id` parameter, the consent example)
- Supabase Docs: [OAuth 2.1 flows](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows) (consent page steps, `access_denied` on deny)
- Supabase JS reference: [`getAuthorizationDetails`](https://supabase.com/docs/reference/javascript/oauth-server-getauthorizationdetails) and [`approveAuthorization`](https://supabase.com/docs/reference/javascript/oauth-server-approveauthorization) (the two response shapes; the redirect URL returned after a decision)
- `@supabase/auth-js` 2.119.0 type definitions in the repo (`denyAuthorization` and the `skipBrowserRedirect` option)
