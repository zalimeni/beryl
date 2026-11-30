# Sharing a recipe by link

A member can send one recipe to someone who does not use Beryl. They make a link. Anyone with the link opens a read-only page, with no sign-in. Issue #282.

Only a recipe with an active link is public, and only through its link. Every other recipe and every other page stays behind sign-in.

## Decisions

The owner chose these on 21 November. They are binding.

- **Link only.** Markdown and PDF may come later, on the same public view.
- **No expiry.** A link lives until a member stops sharing ("Stop sharing"). The table has no `expires_at`.
- **Live.** The page shows the recipe as it is now. A fix shows up at once.
- **Notes are shown.** Hidden: status, review state, cook history, and member names.
- **One active link per recipe.** "Make a new link" revokes the old one.
- **Who may share.** `admin` and `editor`. These are the only roles (#303 removed `groceries`).
- **Photos** are out of scope until recipe photos are shared on purpose (#106).

## What a visitor sees

Title, servings and times, ingredients (with their sections), steps, notes, tags, and the source name with a link when the source is a web address. The page has the `sheet` cook picture and one fixed line beside it: "A good recipe is a secret worth sharing." The line does not rotate (`SHARE_LINES`).

The page has no app bar, no tab bar, and no link into the app except a plain "Sign in" link. All recipe text is untrusted and is drawn as plain text: React escapes it, notes keep their line breaks with CSS only, and a source link is made only for an `http` or `https` address.

## The token

- 32 bytes from the platform's CSPRNG (`crypto.randomBytes`), written as base64url: 43 characters, 256 bits. See `lib/sharing/token.ts`.
- Never a recipe id, a counter, or anything derived from the recipe.
- The web server makes the token and sends the database only its SHA-256 hash (64 lowercase hex characters). The token never reaches the database, its logs, or a backup. Lookup is by hash.
- Because only the hash is kept, **a link cannot be shown again**. The new link shows once, after "Share" or "Make a new link", with Copy and, where the browser has one, the phone's share sheet. To send the recipe again, make a new link, which stops the old one.

## Pieces

| Piece                                    | What it does                                                                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipe_share_links`                     | One row per link: hash, recipe, who made it, when, and `revoked_at`. A partial unique index allows one active link per recipe.                |
| `create_recipe_share_link(recipe, hash)` | Admin or editor. Revokes the active link and adds the new one in one step. Locks the recipe row, so two people sharing at once cannot clash.  |
| `revoke_recipe_share_link(recipe)`       | Admin or editor. "Stop sharing". Takes effect at once.                                                                                        |
| `shared_recipe(token, client_ip)`        | The one function `anon` may run. Returns the allowed fields as json, or null.                                                                 |
| `share_lookup_limits`                    | Counters for failed lookups.                                                                                                                  |
| `/s/[token]`                             | The public page. `apps/web/app/s/[token]/`, outside the `(app)` group. Server rendered, never cached.                                         |
| `lib/sharing/`                           | Token, client address, reading the answer, the lookup (`queries.ts`), and the make and stop mutations.                                        |
| `SharePanel`                             | "Share", "Make a new link", and "Stop sharing" on the recipe page, for admin and editor. Reads only whether a link is active, never the hash. |

Both tables are closed to every API role. Admin and editor may read four columns of `recipe_share_links` (`id`, `recipe_id`, `created_at`, `revoked_at`), through RLS, to see whether a recipe is shared. Nobody can read `token_hash` or `created_by` through the API, and nobody can write the table directly.

## Only one public route

`/s/<token>` is the only new public path. `apps/web/lib/auth/access.ts` lists the public paths (`PUBLIC_PATHS`) and one pattern (`PUBLIC_PATH_PATTERNS`: exactly `/s/` and one segment). `/s`, `/s/`, and `/s/a/b` are not public. `proxy.ts` is unchanged: it sends every other signed-out request to sign-in.

Two tests guard this. `lib/auth/public-routes.test.ts` fails when the list of public paths changes, and it finds every `page` and `route` file under `app/` and checks that each one except the four public ones sends a signed-out visitor to sign-in. A new route is therefore private unless someone changes the list on purpose.

## No oracle

An unknown token, a stopped one, a malformed one, and one refused by the rate limit all give the same answer:

- The database returns null for all four. `shared_recipe` hashes whatever text arrived (cut to 200 characters, so a long token cannot cost more), looks the hash up, and counts one failure. A stopped link is not found by the same query that does not find an unknown one, so the steps do not differ.
- The page calls `notFound()`. Next sends `404` and `app/s/[token]/not-found.tsx`, a static page: "This link is not available". It names no recipe and says nothing about whether one exists.
- The page title is the same for everyone.

What is not hidden, and why it does not matter:

- A valid link takes less work than a miss, because a miss writes a counter row. That tells a holder of a valid link nothing new, and a guesser cannot reach a valid token (below).
- A token with a broken percent escape (`%zz`) gets Next's own plain `500`, before the page runs, as on every route in the app. A valid token is base64url and never contains one, so this says nothing about any recipe.
- The page's script data repeats the visitor's own token back to them.

## Scanning resistance and the rate limit

A 256-bit token cannot be guessed. The limit guards load and noise, not the token.

`shared_recipe` counts failed lookups in `share_lookup_limits`, in a fixed one-hour window:

- **30 failures per client.** The key is `ip:` and the SHA-256 of the client address. The table holds no address.
- **1000 failures in total** (the `all` bucket).

At a limit, every lookup is refused, a valid token too, with the same null answer. A refused lookup writes nothing, so the table cannot grow past about 1000 rows an hour, and stale client rows are deleted on the next failure. The counter is in the database, like `capture_rate_limits`, so it holds across Vercel instances. A Vercel firewall rule was not used: it is not in the repo, so it could not be tested or reviewed here. It can be added on top.

### Where the client address comes from, and what is trusted

The Next server reads the address from `x-vercel-forwarded-for`, which Vercel sets and which replaces any value the visitor sent. It falls back to `x-real-ip` and `x-forwarded-for` for a local run, and to one shared bucket (`unknown`) when there is none. The server passes it to the RPC. See `lib/sharing/client-ip.ts`.

The trust assumptions:

1. The RPC is granted to `anon`, and the publishable key is public. Anyone can call `shared_recipe` directly, with any `client_ip`. So the per-client limit is not a security boundary. It can be dodged by sending different addresses, or used to lock out one address by sending someone else's. It is a guard against a careless client and a first line against noise.
2. The total limit is the one that holds, because it does not depend on the address. The cost is that a person who calls the RPC directly can use up the total in an hour, and then all share links refuse lookups until the window ends. The household's own use of the app is not affected. The limit is high enough that a real visitor with a mistyped link never reaches it.
3. The server's call uses the publishable key only and ignores the visitor's cookies, so a signed-in member's session is never sent. A signed-in member and a stranger are treated the same.

An alternative was a secret key on the server and an RPC for `service_role` only, which would make the address trustworthy. The web app has no secret key by design (see [Configuration](configuration.md)), so this was not done.

## Revoke at once

Nothing caches the page. `/s/:token` sends `Cache-Control: private, no-store, max-age=0`, the page is `force-dynamic`, and the lookup's `fetch` uses `cache: 'no-store'`. "Stop sharing" sets `revoked_at` in the database, and the next lookup reads it.

## Headers

`buildShareHeaders()` in `lib/security/headers.ts` is applied to `/s/:token` after the headers for every route, so it wins:

- `Referrer-Policy: no-referrer`. The token in the address is never sent on. The source link also carries `rel="noopener noreferrer nofollow"`.
- `Cache-Control: private, no-store, max-age=0`
- `X-Robots-Tag: noindex, nofollow, noarchive`, and a `robots` meta tag with the same.

There is no listing, no sitemap, and no link to any shared page from anywhere except the member's own copy of the link.

## What the person sharing sees

On the recipe page, for admin and editor:

- **Share**: makes the link and shows it once, with Copy and, where there is one, Send link (the native share sheet).
- With a link active: **Make a new link** and **Stop sharing**.

The labels are plain (see [Voice](voice.md)). The page's one intro line is the owner's text.

## Tests

- `packages/db/src/recipe-share-links.test.ts`: roles, grants, only the hash stored, one active link, live content, revoke at once, the allowed fields, identical results for every kind of miss, and the rate limits.
- `apps/web/lib/auth/public-routes.test.ts` and `access.test.ts`: the public paths and the redirect of every other route.
- `apps/web/app/s/[token]/*.test.tsx`: plain-text rendering, only a sign-in link, and one not-found page.
- `apps/web/lib/sharing/*.test.ts` and `lib/security/headers.test.ts`.

## Not done

- No expiry. Revoke only, by the owner's choice.
- No view counts and no record of who opened a link.
- No Markdown or PDF. They can use the same public view later (#35).
