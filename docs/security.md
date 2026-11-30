# Security headers

The web app sends these headers on every route. They are built in `apps/web/lib/security/headers.ts` and set in `apps/web/next.config.ts`.

| Header                                | Value                                      | Mode     |
| ------------------------------------- | ------------------------------------------ | -------- |
| `X-Frame-Options`                     | `DENY`                                     | Enforced |
| `X-Content-Type-Options`              | `nosniff`                                  | Enforced |
| `Referrer-Policy`                     | `strict-origin-when-cross-origin`          | Enforced |
| `Permissions-Policy`                  | `camera=(), microphone=(), geolocation=()` | Enforced |
| `Strict-Transport-Security`           | `max-age=63072000; includeSubDomains`      | Enforced |
| `Content-Security-Policy-Report-Only` | see below                                  | Report   |

## The share page

`/s/<token>` (see [Sharing](sharing.md)) is public, so it sends more. `buildShareHeaders()` in `apps/web/lib/security/headers.ts` is set for `/s/:token` after the rule for every route, so its values win:

| Header            | Value                          |
| ----------------- | ------------------------------ |
| `Referrer-Policy` | `no-referrer`                  |
| `Cache-Control`   | `private, no-store, max-age=0` |
| `X-Robots-Tag`    | `noindex, nofollow, noarchive` |

The link is the only secret, so nothing may keep a copy of the page, index it, or tell another site where it was. The page also sets `robots` and `referrer` meta tags.

The route is public on purpose and is the only public route with a variable part. Only a hash of the token is stored. The anon function `shared_recipe()` returns only the allowed fields, answers null for every bad token, and limits failed lookups. A test fails when a public path is added. The trust assumptions of the rate limit are in [Sharing](sharing.md#where-the-client-address-comes-from-and-what-is-trusted).

## Content Security Policy

The policy is report-only. The browser logs a violation in the console and blocks nothing. It stays this way until a person has checked a preview in a real browser (sign-in, recipe list, URL import, Paprika import) and seen no violations. Then rename the header to `Content-Security-Policy` in `buildSecurityHeaders`.

Directives:

- `default-src 'self'`
- `script-src 'self' 'unsafe-inline'` (plus `'unsafe-eval'` in development only)
- `style-src 'self' 'unsafe-inline'`
- `img-src 'self' data:` plus the Supabase https origin, read from `NEXT_PUBLIC_SUPABASE_URL`. Recipe pictures load from signed Storage addresses there, and from no other site.
- `font-src 'self'` (Nunito is self-hosted by `next/font`)
- `connect-src 'self'` plus the Supabase origin over https and wss
- `manifest-src 'self'`
- `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`
- `form-action 'self'` plus the connector callback origins: `https://claude.ai`, `http://localhost:*`, and `http://127.0.0.1:*`. The OAuth consent page posts to itself and then redirects to the connector's callback. Without JavaScript that redirect follows a form post, and `form-action` checks it. The list comes from `CONSENT_FORM_ACTION_SOURCES` in `apps/web/lib/auth/consent.ts`, the same list the consent page checks redirects against. See [connector.md](connector.md).

The Supabase origin is read from `NEXT_PUBLIC_SUPABASE_URL` when the app is built. It is never written in the repo. If the variable is unset, only `'self'` is allowed.

## Known gap

`script-src` allows `'unsafe-inline'` because Next.js writes small inline scripts into each page. A per-request nonce would remove that. It needs the proxy to set the nonce and every page to render dynamically, and it needs a browser test, so it is a follow-up. Until then, the policy still blocks object embeds, foreign frames, foreign form posts, and calls to other origins.

`frame-ancestors` is also sent as `X-Frame-Options: DENY`, which is enforced today even while the policy is report-only.
