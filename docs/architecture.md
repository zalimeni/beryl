# Architecture

This page describes how Beryl is built. It names every component, says where its code lives, and shows how data moves between components. Read this page first. Then follow the links to the feature pages for detail.

The page describes the code on `main`. When a feature page disagrees with the code, the code is right. Fix the feature page.

How to read the page:

- Sections 1 and 2 give the big picture.
- Sections 3 to 10 describe one component each.
- Section 11 shows the data flows, step by step.
- Sections 12 and 13 cover security, environments, and configuration.
- Section 14 lists what is not built yet.

Things that the repo cannot prove are marked **Not confirmed**. Examples are dashboard settings and tests on a real phone.

## 1. System context

Beryl is a family meal planner and grocery manager. A household uses it to plan meals, keep a grocery list, and see what it cooks over time.

```mermaid
flowchart LR
  member["Household member<br/>(browser or installed web app)"]
  phone["iPhone Shortcuts<br/>+ Reminders 'Groceries' list"]
  claude["Claude<br/>(MCP connector)"]
  gha["GitHub Actions"]
  sites["Recipe web sites"]

  subgraph beryl["Beryl"]
    web["Web app<br/>Next.js on Vercel"]
    sync["Edge Function<br/>grocery-sync"]
    mcp["Edge Function<br/>mcp"]
    recipes["Edge Function<br/>recipes"]
    auth["Supabase Auth"]
    db[("Supabase Postgres")]
  end

  member -->|HTTPS| web
  web -->|"publishable key + user session"| db
  web --> auth
  web -->|"URL import (server fetch)"| sites
  phone -->|"device token"| sync
  sync -->|"secret key, two RPCs only"| db
  phone -->|"device token (share sheet)"| recipes
  recipes -->|"secret key, four recipes RPCs only"| db
  recipes -->|"URL import (guarded fetch)"| sites
  claude -->|"OAuth access token"| mcp
  claude -.->|"OAuth 2.1 sign-in"| auth
  auth -.->|"consent page"| web
  mcp -->|"publishable key + user token"| db
  mcp -->|"JWKS"| auth
  gha -->|"read-only login (manual run)"| db
  gha -->|"fetch pages (manual run)"| sites
```

### Who talks to Beryl

| Actor                                              | How it connects                                                                                   | What it can do                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Household member on a phone or desktop             | A browser, or the web app added to the iPhone Home Screen. Both load the Vercel web app.          | Everything their role allows (see section 12.3).                          |
| iPhone Shortcut for grocery sync                   | HTTPS calls to the `grocery-sync` Edge Function with a device token.                              | Pull Beryl's lines. Push back only Beryl's marked reminders (`v2`).       |
| iPhone Shortcut for sharing a recipe link (manual) | The Share sheet opens Safari at `/import?url=`. A person then presses "Read recipe".              | Prefill the import form. It reads nothing until the person presses.       |
| iPhone Shortcut "Add recipes"                      | HTTPS calls to the `recipes` Edge Function with a device token.                                   | Save a recipe from a shared link or copied text, or add a To fix item.    |
| Claude                                             | The MCP connector: the `mcp` Edge Function, signed in through the Supabase Auth OAuth 2.1 server. | Read recipes and the week plan as the signed-in person. It cannot write.  |
| GitHub Actions                                     | Four workflows in `.github/workflows/`.                                                           | Check each pull request. Two manual workflows write fixtures to a branch. |

The household shops from its Reminders list. In the `v2` design (#291), Beryl sends its own lines to that list through the Shortcut, and it knows only its own lines. Items that a person adds by hand stay on the phone. See [Grocery sync](grocery-sync.md).

### What Beryl talks to

| System                    | Why                                                                                                                       | Who calls it                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Recipe web sites          | URL import fetches one page. Instagram import fetches public post pages. The fixture-capture workflow also fetches pages. | The web server (import). A GitHub runner (fixture-capture). |
| Supabase (Postgres, Auth) | All data, sign-in, and the OAuth server for the connector.                                                                | Web app, the Edge Functions, two tools in `tools/`.         |
| Vercel                    | Hosts the web app and builds a preview for each pull request.                                                             | GitHub (deploy hooks). Beryl code does not call Vercel.     |
| Claude (AI)               | Only through the connector. Claude calls Beryl. Beryl never calls an AI API.                                              | Claude calls the `mcp` function.                            |

The app makes no direct AI calls. Do not add any. See `AGENTS.md`.

## 2. Components at a glance

| Component              | Code                                                      | Runs on                        | Talks to                                       |
| ---------------------- | --------------------------------------------------------- | ------------------------------ | ---------------------------------------------- |
| Web app (`@beryl/web`) | `apps/web`                                                | Vercel (Node, region `cle1`)   | Supabase Postgres and Auth. Recipe sites.      |
| Postgres schema        | `supabase/migrations`                                     | Supabase                       | Called by PostgREST.                           |
| Supabase Auth          | Dashboard settings. Consent page in `apps/web/app/oauth`. | Supabase                       | Web app, Claude, `mcp`.                        |
| `grocery-sync`         | `supabase/functions/grocery-sync`                         | Supabase Edge Functions (Deno) | Postgres (RPC, secret key).                    |
| `mcp`                  | `supabase/functions/mcp`                                  | Supabase Edge Functions (Deno) | Auth (JWKS). Postgres (PostgREST, user token). |
| `recipes`              | `supabase/functions/recipes`                              | Supabase Edge Functions (Deno) | Postgres (RPC, secret key). Recipe sites.      |
| `@beryl/core`          | `packages/core`                                           | Inside web, tests, and copies  | Nothing. It is pure code.                      |
| `@beryl/db`            | `packages/db`                                             | Tests only (PGlite)            | Nothing outside the process.                   |
| Tools                  | `tools/*`                                                 | Developer machine and CI       | See section 9.                                 |
| CI                     | `.github/workflows`                                       | GitHub Actions                 | See section 10.                                |

The pnpm workspace covers `apps/*`, `packages/*`, and `tools/*`. The `spikes/` folder is outside the workspace. It holds frozen code from past investigations. Do not edit it. The notes for those investigations are in `docs/spikes/`.

Dependency rule: `apps/web`, the tools, and the Edge Function copies depend on `@beryl/core`. `@beryl/core` depends on nothing in the repo.

## 3. Web app

Code: `apps/web`. Framework: Next.js 16 with the App Router, and React 19. It is TypeScript in strict mode.

### 3.1 Routes and route groups

| Path                                                              | Group   | Purpose                                                        |
| ----------------------------------------------------------------- | ------- | -------------------------------------------------------------- |
| `/` (home)                                                        | `(app)` | Home. Every role can open it.                                  |
| `/plan`, `/plan/add`                                              | `(app)` | Week plan and recipe picker.                                   |
| `/recipes`, `/recipes/new`, `/recipes/[id]`, `/recipes/[id]/edit` | `(app)` | Recipe list, editor, and detail.                               |
| `/import`                                                         | `(app)` | URL, Paprika, and Instagram import.                            |
| `/recipes/to-fix`                                                 | `(app)` | The To fix sub tab of Recipes.                                 |
| `/groceries`                                                      | `(app)` | Beryl's own lines, by state.                                   |
| `/settings/*`                                                     | `(app)` | Household, preferences, members, devices, account, appearance. |
| `/attention`, `/recipes/import`                                   | `(app)` | Redirects to `/import` or `/recipes/to-fix`. Old links work.   |
| `/sign-in`, `/auth/confirm`, `/auth/callback`                     | none    | Sign-in.                                                       |
| `/s/[token]`                                                      | none    | A recipe shared by link. Public. See [Sharing](sharing.md).    |
| `/no-access`                                                      | none    | A signed-in person with no member row. Claim admin lives here. |
| `/oauth/consent`                                                  | none    | The consent page for the connector (section 5.3).              |
| `/pwa-icons/[file]`, `/manifest.webmanifest`                      | none    | Install icons and manifest. No sign-in needed.                 |

The `(app)` group has one layout, `app/(app)/layout.tsx`. It draws the app bar and the tab bar once. Two parallel routes, `@title` and `@action`, fill the app bar with the page title and its main action. The layout also mounts `RefreshOnReturn`. That component refreshes data when a person returns to the app. See [Navigation](navigation.md).

The tabs are Plan, Recipes, Groceries, Import, and More. Every member sees every tab. The tab rules are in `lib/nav/tabs.ts`.

### 3.2 Server components, client components, and server actions

- **Pages are server components.** A page reads data on the server and sends HTML. It reads data through `lib/<feature>/queries.ts`.
- **Mutations are server actions.** Each feature has `app/(app)/<feature>/actions.ts` with `'use server'`. An action checks the role, validates input, calls a `lib/<feature>/mutations.ts` function, and calls `revalidatePath`. An action that changes flagged lines calls `revalidatePath('/', 'layout')`, because the Import count lives in the layout.
- **Client components are small.** They hold forms (`useActionState`), the app bar, the Paprika file reader, and `RefreshOnReturn`. A form works without JavaScript where it did before.
- **There is no client data layer.** No code imports `lib/supabase/client.ts` today. The browser never queries Supabase directly. There is no service worker, no offline mode, no polling, and no realtime subscription.

Each `lib/<feature>/` folder follows one pattern. Read code goes in `queries.ts`. Write code goes in `mutations.ts`. Pure input checks go in `validate.ts` or `input.ts`. Files that touch the database start with `import 'server-only'`. Pure files have unit tests beside them.

The feature folders are `appearance`, `attention`, `auth`, `brand`, `cooked`, `corrections`, `env`, `groceries`, `import`, `instagram`, `nav`, `paprika`, `plan`, `preferences`, `recipes` (with `recipes/import`), `security`, `supabase`, `theme`, `ui`, and `voice`.

### 3.3 How the app creates Supabase clients

The app uses only the publishable key and the person's own session. It has no secret key.

| File                     | Used by                                           | What it does                                                                                                                |
| ------------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `lib/supabase/server.ts` | Server components, server actions, route handlers | `createServerClient` from `@supabase/ssr`. It reads and writes the session cookies. It makes a new client for each request. |
| `lib/supabase/proxy.ts`  | `proxy.ts`                                        | Refreshes the session cookie and reports whether a valid user exists.                                                       |
| `lib/supabase/client.ts` | Nothing today                                     | A browser client. It uses the same publishable key.                                                                         |

Because every query runs as the signed-in user, row-level security (RLS) applies to every query. Role checks in the web app only choose what to show. RLS is the real check.

Auth lookups use `getClaims()`, which validates the token signature. Code never trusts `getSession()` on the server. Each request makes one lookup: `getViewer()` in `lib/auth/session.ts` is cached per request. It checks the token and reads the person's `members` row. The result is one of `signed-out`, `non-member`, or `member` with a role. `requireRole()` redirects when the role does not fit.

### 3.4 The proxy (middleware)

Next.js 16 calls it the proxy. The file is `apps/web/proxy.ts`. It runs before every matched request. It does two things:

1. It refreshes the session cookie (`updateSession`). Server components cannot write cookies, so this is the one place that refreshes an expired token.
2. It redirects. A signed-out visitor goes to `/sign-in?next=<path>`. A signed-in visitor on `/sign-in` goes home.

It does not check roles. Pages do that, and RLS enforces it. The public paths are `/sign-in`, `/auth/confirm`, `/auth/callback`, and `/s/<token>` (exactly one segment after `/s/`, #282). A test fails if another appears. The matcher skips static files, images, fonts, the manifest, and the icon routes. A browser fetches those without cookies, and a redirect would break installing the app.

`safeNextPath()` in `lib/auth/access.ts` turns any `next` value into a same-site path. It refuses `//host`, backslashes, and control characters.

### 3.5 Security headers and CSP

`next.config.ts` sets headers on every route. The code is `lib/security/headers.ts`.

| Header                                                    | Mode        |
| --------------------------------------------------------- | ----------- |
| `X-Frame-Options: DENY`                                   | Enforced    |
| `X-Content-Type-Options: nosniff`                         | Enforced    |
| `Referrer-Policy`                                         | Enforced    |
| `Permissions-Policy` (no camera, microphone, or location) | Enforced    |
| `Strict-Transport-Security`                               | Enforced    |
| `Content-Security-Policy-Report-Only`                     | Report only |

The CSP is report-only. A violation shows in the browser console. Nothing is blocked, and no report endpoint exists. `script-src` allows `'unsafe-inline'`, because Next.js writes inline scripts. A per-request nonce would remove that (issue #208). The `connect-src` list adds the Supabase origin, and so does `img-src`, because recipe pictures load from signed Storage addresses there (see [Recipe pictures](recipes.md#recipe-pictures)). `img-src` allows no other site. The build reads that origin from `NEXT_PUBLIC_SUPABASE_URL`. `form-action` also allows the connector callback origins. See [Security headers](security.md).

### 3.6 Other build facts

- **Function region.** `apps/web/vercel.json` sets `regions` to `cle1`. Keep the region near the Supabase database.
- **Shared code.** `next.config.ts` sets `transpilePackages: ['@beryl/core']`, because `@beryl/core` ships TypeScript source. The Vercel project must include files outside `apps/web`.
- **Environment.** `lib/env` validates variables with zod. Validation is lazy. It runs on the first call, so `next build` works with no values set.
- **Appearance.** Theme and density live in cookies on each device. They are not in the database. The root layout reads them, so the first paint has the right theme.
- **Install.** The manifest lets a phone add Beryl to the Home Screen. The icons are built from `public/logo-mark.*` at build time.
- **Fonts.** Nunito is self-hosted at build time. Pages make no request to Google.

## 4. Supabase Postgres

Code: `supabase/migrations/` (SQL) and `supabase/seed.sql` (generic seed data for local use). The hosted deploy does not apply the seed. Data that production needs ships as a migration. The starter ingredient catalog is one example.

### 4.1 Schema by domain

There are 16 tables. All are in the `public` schema.

| Domain              | Tables and views                                                                        | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Members and roles   | `members`                                                                               | One row per person. `role` is `admin` or `editor` (#303 removed the old `groceries` value). `user_id` references `auth.users` and cascades on delete.                                                                                                                                                                                                                                                                                |
| Recipes             | `recipes`, `recipe_ingredients`, view `recipe_list`                                     | A recipe has `status` (`to_try`, `keep`), `role` (`prep`, `quick`, `either`), `tags`, `exclude_from_fixtures`, and `image_path` (the picture's path in the private `recipe-images` Storage bucket, or null; #325). A line keeps `original_text`, the parsed fields, `item`, `needs_review`, `flag_only_unmatched`, and `fixed_at`. `recipe_list` adds `search_text`.                                                                 |
| Catalog and aliases | `canonical_ingredients`, `ingredient_aliases`                                           | A canonical row has a lowercase singular `name`, `food_group`, `shelf_life_class`, `nutrient_ref`, and `grams_per_unit`. An alias is unique across all ingredients.                                                                                                                                                                                                                                                                  |
| Attention (To fix)  | `attention_items`, views `lines_to_fix`, `unmatched_wordings`, `attention_summary`      | Items have a `kind`: `import_failed`, `recipe_incomplete`, `grocery_unmapped`, or `other`. The two views list flagged lines. The summary view feeds the Import count.                                                                                                                                                                                                                                                                |
| Parse corrections   | `parse_corrections`, view `fixture_export_lines`                                        | An append-only log. Each row holds the text, the first reading, the corrected reading, the `kind`, and `parser_version`. `exportable` follows the recipe's privacy switch.                                                                                                                                                                                                                                                           |
| Household settings  | `household_settings`, `preferences`, `preference_notes`, view `active_preference_notes` | `household_settings` always has one row. It holds the planning day, option count, recency window, and time zone. Notes have an `expires_on` date.                                                                                                                                                                                                                                                                                    |
| Meal plan           | `plan_entries`                                                                          | One row per planned recipe. `slot` is `weeknight_meal`, `prep_session`, or `leftovers`. `meal_id` is null for a main and set to the main's row for a side or dessert (an extra).                                                                                                                                                                                                                                                     |
| Cooked log          | `cooked_meals`, view `recipe_cook_stats`                                                | One row per cooked meal. `plan_entry_id` is null for an unplanned meal. The stats view gives the count and last date per recipe.                                                                                                                                                                                                                                                                                                     |
| Groceries           | `grocery_devices`, `grocery_queue`, `grocery_queue_recipes`, `grocery_purchases`        | Devices hold a token hash, a purpose (`sync` or `recipes`), and the Reminders list name (#303, #295). The queue holds Beryl's lines and their states, and `grocery_queue_recipes` links each line to its recipes. Purchases are recorded from pushes, one per bought line. `canonical_ingredients.buy_as` and `recipe_ingredients.buy_as` hold the buy-as kinds (#293, #304). See [Grocery sync](grocery-sync.md#what-beryl-stores). |

Other facts:

- Recipe pictures are files in a private Supabase Storage bucket, `recipe-images`, not rows. The migration `20261122220000_recipe_images.sql` creates the bucket and three policies on `storage.objects` (read, add, delete for admin and editor members; none for `anon`). The web app makes a short-lived signed address for each picture it shows. It deletes a recipe's files through the Storage API when the recipe is deleted. See [Recipe pictures](recipes.md#recipe-pictures).
- The database stores no AI output and no secrets. It stores only a SHA-256 hash of each device token.
- Preferences are data in the database, not code. The planner does not read them yet (section 14).
- `canonical_ingredients.food_group`, `nutrient_ref`, and `grams_per_unit` exist for later nutrition features (#31). No feature reads them yet.

### 4.2 The RLS model

- Every table has RLS on. Policies apply to the `authenticated` role only.
- `anon` has no privilege on any table. A signed-out request gets a permission error. The one thing `anon` may do is run `shared_recipe()`, which reads a recipe through a hashed share token (#282).
- Each migration revokes all table rights from `anon`, `authenticated`, and `service_role`. It then grants only what is needed. Column-level grants limit which columns a person can insert or update. For example, nobody can set a timestamp or move a `members` row to another user.
- `service_role` (the secret key) has no right on any table, view, or sequence in `public`. It bypasses RLS, so a table right would reach every row. It can only run the six definer functions that `grocery-sync` and `recipes` call. The default privileges of `postgres` in `public` no longer include `service_role`, so a new table, sequence, or function stays closed to it unless a migration grants it. Migration `20261121190000_service_role_reach.sql` set this up (#152).
- The default privileges of `postgres` in `public` grant `anon` and `authenticated` nothing either, so a new table, view, sequence, or function stays closed until its migration grants it (#280, `20261121200000_no_default_api_grants.sql`). New functions still get `execute` for `PUBLIC` from Postgres, so each migration revokes it. The `supabase_admin` defaults still grant to all API roles; the migration role cannot change them, and no object in `public` belongs to that role.
- Policies call `current_member_role()`. It is a `security definer` function that returns the caller's role or null. Policies wrap it in `(select ...)`, so Postgres evaluates it once for each statement.
- Admin and editor can read and write recipes, the catalog, attention items, corrections, settings, preferences, the plan, and the cooked log.
- Every member is an admin or an editor, and both can use the grocery tables (#303 removed the `groceries` role). A person cannot insert queue lines through the API: `grocery_queue_send` does it. A person can delete a pending line.
- Admins read and change every `grocery_devices` row; an editor adds devices and reads and changes only their own (#303). Nobody reads the token hash. Only admins write `members`.
- Each device has a purpose, `sync` or `recipes`, picked by the admin or editor who adds the device (#303). A purpose cannot change. `grocery-sync` accepts only `sync` tokens, and `recipes` accepts only `recipes` tokens. A device works only while the member who issued it is still a member.
- A trigger blocks deleting or demoting the last admin. It applies to everyone, including the dashboard.
- No role can truncate a table.

[Sign-in and roles](auth.md) has the policy table. It lists only the first group of tables. Use the migrations as the full source.

### 4.3 Functions and views

**Security definer functions** run with their owner's rights. Each has an empty `search_path`. Each revokes `execute` from `public` and `anon`, then grants it to the roles that need it. These are the definer functions:

| Function                                                                                                        | Who may run it                    | Why it is definer                                                                                  |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------- |
| `current_member_role()`                                                                                         | `authenticated`                   | Lets policies read `members` without a loop.                                                       |
| `claim_first_admin()`, `can_claim_first_admin()`                                                                | `authenticated`                   | Bootstrap. See section 5.2.                                                                        |
| `add_member_by_email()`                                                                                         | `authenticated`                   | Reads `auth.users`. It checks first that the caller is an admin.                                   |
| `grocery_last_sync()`                                                                                           | `authenticated`                   | Gives non-admins the last sync times without the device rows.                                      |
| `grocery_sync_pull_v2()`, `grocery_sync_push_v2()`, `grocery_sync_device()`                                     | `service_role` (the first two)    | The Edge Function calls them. Section 6.5.                                                         |
| `recipes_begin()`, `recipes_catalog()`, `recipes_save_recipe()`, `recipes_record_failure()`, `recipes_device()` | `service_role` (all but the last) | The `recipes` function calls them. Section 6.7.                                                    |
| `grocery_queue_send()`                                                                                          | `authenticated`                   | Writes a reviewed send in one transaction, after it checks that the caller is a member.            |
| `create_recipe_share_link()`, `revoke_recipe_share_link()`                                                      | `authenticated`                   | Write `recipe_share_links`, which no API role can write. Each checks for admin or editor.          |
| `shared_recipe()`                                                                                               | `anon` (the only such function)   | The public share page. Returns the allowed fields for one hashed token. See [Sharing](sharing.md). |
| Triggers: `members_keep_last_admin`, `parse_corrections_before_insert`, `recipes_sync_corrections_exportable`   | none (trigger only)               | They need rights the caller lacks.                                                                 |

**Security invoker functions** run as the caller, so RLS applies to every row they touch. They are `save_recipe`, `save_recipe_recording_edits`, `set_recipes_status`, `set_recipes_tag`, `resolve_ingredient_line`, `record_line_correction`, `fix_ingredient_line`, `match_ingredient_line`, `create_ingredient_for_line`, `correction_context_reasons`, and `household_today`. Each one does several writes in one transaction, so a failure changes nothing.

**Views** use `security_invoker = true`, so a view applies the caller's RLS. These are `recipe_list`, `recipe_cook_stats`, `lines_to_fix`, `unmatched_wordings`, `attention_summary`, `active_preference_notes`, and `fixture_export_lines`.

One view is the exception: `fixture_export_api.fixture_export_import_fixes` runs with its owner's rights, so RLS on `feedback` and `recipes` does not apply to it. The export role cannot read those tables, and the view is the only way in for shared import fixes. The view's own `where` is the boundary: it needs a recipe, drops dismissed feedback and recipes that stay out of shared test data, and projects only the correction keys and two days. It sits in its own schema so the API does not list it, and only `fixture_export` has usage on that schema and select on the view.

### 4.4 The migration workflow

1. Name the file `<YYYYMMDDHHMMSS>_<snake_case_description>.sql`. Get the stamp from `date -u +%Y%m%d%H%M%S`.
2. The stamp must sort after every migration on `main`. If it does not, use the last stamp plus one second.
3. Never edit, rename, or delete a migration that has merged. Add a new one.
4. In each new SQL function, revoke `execute` from `public` and `anon`, and grant it to the roles that need it, in the same migration.
5. Run `pnpm db:types` and commit `apps/web/lib/supabase/database.types.ts`.
6. Open a pull request. The CI job `migrations` runs `tools/check-migrations` against the base branch. A test in `tools/db-types` fails while the committed types are stale.
7. On merge to `main`, the Supabase GitHub integration applies the new files to production in filename order. Production refuses a stamp that is earlier than one it already applied.

There is no staging database. A migration applies to production on merge, so test it in `packages/db` first.

**Generated types.** `tools/db-types` applies every migration to an in-process Postgres (PGlite), reads the `public` schema from the catalogs, and writes `database.types.ts` in the shape of `supabase gen types`. It needs no network and no Supabase CLI. The [Supabase README](../supabase/README.md) lists the known differences from the official generator.

## 5. Supabase Auth

### 5.1 Sign-in methods

- **Email and password.** A server action calls `signInWithPassword`.
- **Emailed code.** A server action calls `signInWithOtp` with `shouldCreateUser: false`. The person types the code, and `verifyOtp` checks it. The email template may also carry a link to `/auth/confirm`. That page needs a button press before it verifies, so email scanners cannot use up the link.
- **Google (off by default).** It turns on only when `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED` is exactly `true`. It uses OAuth with PKCE through `/auth/callback`.

There is no public sign-up. The owner creates each account in the Supabase dashboard. Errors do not show whether an account exists. **Not confirmed:** that "Allow new users to sign up" and anonymous sign-ins are off in production. The repo cannot show dashboard settings. See [Sign-in and roles](auth.md).

### 5.2 Member bootstrap

An account has no access until it has a `members` row.

1. A signed-in person with no row sees `/no-access`.
2. The page calls `can_claim_first_admin()`. It returns true only while `members` is empty.
3. If true, the page shows a "Claim admin" button. The button calls `claim_first_admin()`. The function locks `members`, checks again, and inserts the caller as `admin`. It works only at the `read committed` isolation level. It refuses anonymous users.
4. After that, an admin adds each person at Settings, Members. That action calls `add_member_by_email()`. The account must already exist and have a confirmed email.

### 5.3 The OAuth 2.1 server and the consent page

Supabase Auth acts as the OAuth 2.1 server for the Claude connector. Supabase handles client registration, codes, tokens, refresh, and revocation. Beryl adds two parts:

- **The consent page**, `/oauth/consent` (`apps/web/app/oauth/consent`). Supabase sends the browser there with `?authorization_id=<id>`.
- **Token checks** inside the `mcp` function (section 6.3).

The consent page:

1. Checks that the id has a safe shape.
2. Sends a signed-out person to `/sign-in` and back to the same request.
3. Refuses a signed-in person who is not a member.
4. Asks Supabase for the request details, and refuses a request that belongs to another user.
5. Shows the app name, the callback host, and the scopes.
6. On Approve or Deny, a server action calls Supabase. It then redirects only to the `redirect_url` that Supabase returned. That URL must be on the allow list (`claude.ai`, or a loopback address for Claude Code) and match the callback that Supabase showed.

Any member role may approve. The connector acts as that person, and RLS limits it. See [Connector](connector.md#safety-checks).

## 6. Edge Functions (Deno)

### 6.1 What Supabase Edge Functions are

A Supabase Edge Function is a small server-side TypeScript program. It runs on Deno, a JavaScript and TypeScript runtime with Web-standard APIs such as `fetch`, `Request`, `Response`, and Web Crypto. Supabase serves each function over HTTPS at `<project-url>/functions/v1/<name>`.

Beryl deploys functions from `supabase/functions/`. `supabase/config.toml` declares each function. When the Supabase GitHub integration has "Deploy to production" on, a merge to `main` deploys them. If that option is off, deploy by hand with `supabase functions deploy <name> --no-verify-jwt`. **Not confirmed:** that the option is on in production.

Supabase sets `SUPABASE_URL` and the project keys in every function. Beryl's functions need no secrets of their own. The only optional secrets are `MCP_RESOURCE_URL`, `MCP_AUTH_ISSUER`, and `MCP_ALLOWED_ORIGINS` for `mcp`.

### 6.2 Why `verify_jwt` is false for every function

By default the Supabase gateway rejects any call that has no valid Supabase JWT, before the function runs. Every function sets `verify_jwt = false`, for different reasons:

- `grocery-sync` and `recipes`: The Shortcut sends a Beryl device token, not a Supabase JWT. The gateway would reject every call. The function checks the token itself.
- `mcp`: Claude's first request has no token. It must reach the function to get the `401` with the metadata pointer that starts sign-in. The gateway would also accept a web-app session token. The function verifies every token itself.

So each function carries its own authentication. Never remove that check from the code.

### 6.3 The `app.ts` and `index.ts` split

Each function has the same layout:

| File          | Job                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `index.ts`    | One line: `Deno.serve(createApp(Deno.env, fetch))`. It is the entry point.                        |
| `app.ts`      | `createApp(env, fetchFn)`. It reads settings from the environment and builds the request handler. |
| `app.test.ts` | Deno tests that run `createApp` with a fake environment and a fake `fetch`.                       |
| `core/`       | Generated copies of files from `packages/core` (section 6.4). All request logic lives here.       |
| `deno.json`   | An empty import map.                                                                              |

The split keeps the logic testable. `app.ts` takes the environment and `fetch` as arguments, so tests need no network. `recipes` also takes the name lookup: `createApp(env, fetchFn, resolve)`.

### 6.4 Vendored `core/` copies

Supabase deploys only `supabase/functions/`. A function cannot import `@beryl/core` as a package. So each function has a `core/` folder with copies of the files it needs.

- The list of files is `packages/core/src/groceries/vendor/vendor.ts`. It has one target for `grocery-sync` (5 files), one for `mcp` (12 files), and one for `recipes` (37 files: the handler, the URL guard and guarded fetch, the recipe readers, and the ingredient parser). Two sources named `types.ts` get renamed copies.
- `pnpm --filter @beryl/core vendor:functions` writes the copies. It adds a header (`GENERATED ... Do not edit`) and rewrites relative imports to `./name.ts`.
- A test in `packages/core` (`vendor.test.ts`) fails when a copy is out of date.
- Never edit a copy by hand. Edit the source, then run the command.
- Source files must use only Web-standard APIs, so they run in Deno and in Node.

### 6.5 `grocery-sync`

Contract: [Grocery sync](grocery-sync.md). Routes: `POST .../v2/pull` and `POST .../v2/push` (#127). The push refuses an empty snapshot unless the body says `allowEmpty: true`, and has an acknowledge-only form that sends `delivered` and no `items`. With `scope: "all"` it drops every item that is not marked before the database call. `app.ts` reads the `BERYL_APP_URL` setting and passes it in. When the setting is missing, the v2 pull still works and returns paths instead of full URLs, and the function logs one warning at start.

Authentication and data access:

1. The handler reads `Authorization: Bearer <token>`. It checks that the token has the shape `bgs_` plus 43 base64url characters.
2. It hashes the token with SHA-256.
3. It calls one of two RPCs through PostgREST: `grocery_sync_pull_v2` or `grocery_sync_push_v2`. It passes the hash.
4. The call uses the project secret key. `app.ts` reads `SUPABASE_SECRET_KEYS` (the `default` key) or the legacy `SUPABASE_SERVICE_ROLE_KEY`. Only this function and `recipes` use a secret key.
5. The RPC functions are `security definer`. They look up an active device by hash. They raise SQLSTATE `28000` for an unknown device (a revoked device is deleted, so it is unknown), or a device whose purpose is not `sync`, and the handler returns `401`.
6. `service_role` has no rights on any table in `public`, the grocery tables included (section 4.2). It can run these two functions and the four `recipes` functions. A leaked hash alone cannot sync.

What it reads and writes:

| Call | Reads                                                                                                              | Writes                                                                                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull | `grocery_queue` (pending lines, expired claims, this device's claims), `grocery_queue_recipes`, `recipes` (titles) | The claim on each returned line, and the device timestamps.                                                                                                            |
| Push | `grocery_queue` (this device's list), `grocery_purchases`                                                          | Line states, one purchase per bought line, the reported list name, and the device timestamps. One transaction under an advisory lock, so two pushes cannot interleave. |

Before the RPC, the handler cleans every text field with `cleanTextLine`. It removes control, zero-width, and bidirectional characters. It caps the body at 256 KiB and 500 items. It never logs a token, a header, or item text.

### 6.6 `mcp`

Contract and limits: [Connector](connector.md). The server is stateless. It speaks MCP Streamable HTTP with JSON responses only. It supports `initialize`, `ping`, `tools/list`, and `tools/call`. It has no SSE stream and no session. It does not use the MCP SDK. The handler is about 270 lines in `packages/core/src/connector/handler.ts`.

Request handling:

1. `GET <endpoint>/oauth-protected-resource` returns the RFC 9728 metadata. It names the Supabase Auth URL as the authorization server. It needs no token.
2. Every `POST` needs a bearer token. Without one, the answer is `401` with a `WWW-Authenticate` header that points to the metadata.
3. The function verifies the JWT itself (`jwt.ts`) against the Auth server's JWKS. The algorithm must be ES256 or RS256. It checks the signature, issuer, audience (`authenticated`), expiry, and role. It refuses anonymous users. It requires a `client_id` claim, so a web-app session token is refused. If the JWKS cannot be fetched, the answer is `503`. The function fails closed. Keys are cached for 10 minutes.
4. A request with an `Origin` header that is not allowed gets `403`.
5. Tools read data through PostgREST with the **publishable key** as `apikey` and the **caller's token** as `Authorization`. RLS decides what each tool sees. The function never reads a secret key, and it refuses a key that starts with `sb_secret_`.

Tools (all read only):

| Tool             | Reads                                                                     |
| ---------------- | ------------------------------------------------------------------------- |
| `search_recipes` | `recipe_list`, `recipe_ingredients`, `recipe_cook_stats`                  |
| `get_recipe`     | `recipe_list`, `recipe_ingredients`, `recipe_cook_stats`                  |
| `get_week_plan`  | `household_today()`, `household_settings`, `plan_entries`, `cooked_meals` |

Untrusted text: recipe titles, tags, notes, sources, ingredient lines, and steps can come from web pages. The server returns each such field inside an `untrusted` object. It removes hidden characters and cuts text to a length cap. Every result starts with a fixed note that says the text is data and never an instruction. Ids, statuses, numbers, and dates stay outside `untrusted`. See [Connector threat model](connector-threats.md).

### 6.7 `recipes`

Contract: [Add recipes](add-recipes.md). One call: `POST .../v1/recipes` with `{url, text}`.

1. The handler checks the route, the method, and the token shape, then reads at most 64 KB of body and checks the link with the URL import's rules.
2. It hashes the token and calls `recipes_begin` with the secret key. That checks the device by hash (`28000`, then `401`), checks that the device's purpose is `recipes` and that the member who issued it is still a member (`BR403`, then `403`), and counts the request against 30 per device per hour (`53400`, then `429`). Nothing is fetched before this passes.
3. It fetches the page with the guarded fetch in `packages/core/src/recipe-import/fetch-page.ts`, a port of the web app's. An Instagram link reads the caption. When the page gives no recipe, it reads the copied text.
4. A recipe goes through `recipes_catalog` (to match lines) and `recipes_save_recipe`, which calls `save_recipe` as its owner: To try, not reviewed. No recipe goes to `recipes_record_failure`: an `import_failed` To fix item with the link and the text.
5. `service_role` reaches recipe data only through these functions, and each checks the device and its purpose again.

The web app and this function each have a copy of the URL guard. The core copy passes the web copy's tests.

### 6.8 Deno CI

The CI job `deno` runs for each function (`grocery-sync`, `mcp`, and `recipes`). It runs `deno check` on `index.ts` and `app.test.ts`, which also checks the vendored copies. Then it runs `deno test` on the function folder. Vitest in `packages/core` tests the request logic. The Deno tests cover the wiring in `app.ts`.

## 7. `packages/core`

Package: `@beryl/core`. It is pure code with no side effects. It has no runtime dependencies. The web app imports it as source. The Edge Functions use generated copies of some files. The tools import it too.

| Folder           | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ingredients/`   | The ingredient line parser, the unit table, the flag rule, catalog matching, and `toRecipeIngredientRows`. It also holds the accuracy eval in `eval/`.                                                                                                                                                                                                                                                                                                                              |
| `catalog/`       | The starter catalog as TypeScript, and the generator that writes it as a migration.                                                                                                                                                                                                                                                                                                                                                                                                 |
| `recipe-import/` | Reads a recipe from a web page. It parses JSON-LD (`schema.org` Recipe data) and cleans field text. A small HTML-to-text helper strips tags and decodes entities inside fields. It also reads an Instagram export's saved collections and finds a recipe in a post caption. `find-image.ts` finds the page's picture address, and `fetch-image.ts` fetches it through the same guarded fetch (`fetchGuarded`), accepting only JPEG, PNG, and WebP by their first bytes, up to 5 MB. |
| `paprika/`       | Maps one Paprika recipe to an editor draft. It also holds the tag rules, duration parsing, limits, and `readPaprikaPhoto`, which decodes and checks a photo (not yet sent to the server).                                                                                                                                                                                                                                                                                           |
| `plan/`          | Plan week maths (`week.ts`), cooked-log rules (`cooked.ts`), and option ranking (`options.ts`).                                                                                                                                                                                                                                                                                                                                                                                     |
| `preferences/`   | Local-date helpers and note expiry.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `recipes/`       | Recipe search patterns, shared by the web list and the connector.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `groceries/`     | The grocery-sync request handler, snapshot cleaning, summaries, device tokens, and the vendor script.                                                                                                                                                                                                                                                                                                                                                                               |
| `add-recipes/`   | The `recipes` request handler (Add recipes), recipe limits and ingredient rows for a shared recipe, and its notification text. `recipe-import/` also holds the URL guard and guarded fetch it uses.                                                                                                                                                                                                                                                                                 |
| `connector/`     | The MCP handler, tool definitions, JWT checks, key cache, result shaping, and the untrusted-text helpers.                                                                                                                                                                                                                                                                                                                                                                           |
| `text.ts`        | Shared text normalising.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

### 7.1 The parser and `PARSER_VERSION`

`parseIngredientLine` and `parseIngredientBlock` read a line into a quantity, an upper quantity, a unit, an item, a note, and a package size. A flag rule adds review reasons (for example `quantity-missing`, `unknown-unit`, `multi-item`). `matchLineItem` then looks the item up in the catalog by name, alias, singular form, or compound parts. `toRecipeIngredientRows` builds the rows that `save_recipe` stores. A line with no catalog match gets `unmatched-item`. A line that is only equipment gets `equipment`.

`PARSER_VERSION` (now `6`) is in `packages/core/src/ingredients/version.ts`. Raise it whenever a change can alter parse output or the flag rule. Every correction stores the version that made the first reading. A test fails when the output on a frozen sample changes and the version does not.

The fixture sets under `packages/core/testdata/ingredients/` include blind sets. Never read or print a blind set line by line. Look at counts only. See [Ingredient parsing](ingredient-parsing.md).

### 7.2 Sharing between web and functions

- The web app imports `@beryl/core` directly. Next.js compiles it (`transpilePackages`).
- The functions use copies made by the vendor script (section 6.4).
- Both paths run the same logic, so a rule has one source.

## 8. `packages/db`

Package: `@beryl/db`. It gives tests an in-process Postgres (PGlite), so tests need no Docker and no running database.

- `createMigratedDb()` starts an empty database. It first runs a test-only shim (`supabase-shim.ts`) that adds the `anon`, `authenticated`, and `service_role` roles, a minimal `auth.users`, `auth.uid()`, `auth.jwt()`, and the default privileges that `postgres` has in `public` on a new Supabase project. It then applies every migration in filename order. It can also apply `seed.sql`. `default-privileges.test.ts` checks that a new object grants the API roles nothing.
- `queryAs`, `asActor`, `user`, `anon`, and `createAuthUser` run statements as a given role or user. Tests use them to check RLS and grants.
- The tests cover the schema, RLS for every table, `save_recipe`, corrections, the starter catalog, the meal plan, the cooked log, and the grocery sync functions.
- Never copy the shim into a migration. The shim is not Supabase.

One limit: PGlite is a newer Postgres than production, and it is not Supabase. Tests cannot check the live project, Auth settings, or PostgREST.

## 9. `tools/`

| Tool                       | Package                     | What it does                                                                                                                                                                                                           | Used by                                 |
| -------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `tools/check-migrations`   | `@beryl/check-migrations`   | Compares the migrations on a branch with the base branch. It fails on an edited, renamed, or deleted merged migration, a bad name, a stamp that does not sort after the last one, or a stamp more than 24 hours ahead. | CI job `migrations`.                    |
| `tools/db-types`           | `@beryl/db-types`           | Generates `database.types.ts` from the migrations (section 4.4).                                                                                                                                                       | `pnpm db:types`. A test in `pnpm test`. |
| `tools/corrections-export` | `@beryl/corrections-export` | Reads exportable corrections through a read-only login and writes fixture files.                                                                                                                                       | Workflow `Export corrections`.          |
| `tools/fixture-capture`    | `@beryl/fixture-capture`    | Fetches recipe pages and keeps anonymized ingredient lines and made-up JSON-LD structure pages.                                                                                                                        | Workflow `Capture fixtures`.            |

Details: [Corrections export](corrections-export.md) and [Fixture capture](fixture-capture.md).

## 10. CI and workflows

All four workflows are in `.github/workflows/`.

### 10.1 `ci.yml`: on every pull request and push to `main`

| Job           | Runs on     | What it does                                                                                          |
| ------------- | ----------- | ----------------------------------------------------------------------------------------------------- |
| `check`       | PR and push | `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.           |
| `migrations`  | PR only     | Runs `check-migrations` against the base branch. It fetches full history.                             |
| `deno`        | PR and push | A matrix of `grocery-sync`, `mcp`, and `recipes`. It runs `deno check` and `deno test` (Deno v2.9.6). |
| `secret-scan` | PR and push | Installs a pinned gitleaks release, verifies its checksum, and scans the full git history.            |

The workflow has read-only `contents` permission. A new push to the same ref cancels the older run. Checkouts do not keep credentials.

### 10.2 Manual workflows

| Workflow             | Trigger             | What it does                                                                                                                            | Secrets and variables (names only)                                                                                           |
| -------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `Export corrections` | `workflow_dispatch` | Exports corrections as fixtures, checks the changed files, runs lint, core typecheck, and core tests, and opens a draft pull request.   | `FIXTURE_EXPORT_DATABASE_URL`, `FIXTURE_EXPORT_DATABASE_CA`. Variables `CORRECTIONS_EXPORT_REPO`, `CORRECTIONS_EXPORT_BASE`. |
| `Capture fixtures`   | `workflow_dispatch` | Fetches the listed pages, checks that no output holds a real address, and pushes the outputs to a new branch. It opens no pull request. | `FIXTURE_CAPTURE_URLS` (secret, or variable).                                                                                |

Both use the automatic `GITHUB_TOKEN`. Neither has a schedule. Without `FIXTURE_EXPORT_DATABASE_URL`, `Export corrections` ends with a notice and does nothing.

### 10.3 Action pinning and Dependabot

- Every third-party action is pinned to a full commit SHA, with the version in a comment.
- Dependabot updates the `github-actions` ecosystem weekly. It groups all updates into one pull request and uses the commit prefix `chore(ci)`. It does not update npm packages.
- A pre-commit hook config runs gitleaks, Prettier, and ESLint on staged files.

### 10.4 `e2e.yml`: browser tests on previews

Each pull request gets a Supabase preview branch (migrations, then `supabase/seed.sql`) and a Vercel preview that points at it. When Vercel reports a successful `Preview` deployment, `e2e.yml` runs the Playwright journeys in `apps/web/e2e` against the deployment's target URL. It sends the Vercel automation bypass secret as a header. It uploads the report and traces as artifacts. It skips with a notice, and passes, until `VERCEL_AUTOMATION_BYPASS_SECRET` is set. It never runs for production. Details, local runs, and owner steps: [Testing](testing.md). **Not confirmed:** that branching and the Vercel integration are turned on. The repo cannot show dashboard settings.

## 11. Data flows

### 11.1 Sign-in

```mermaid
sequenceDiagram
  actor P as Person
  participant W as Web app (server)
  participant A as Supabase Auth
  participant D as Postgres
  P->>W: Open any page
  W-->>P: Redirect to /sign-in?next=path (proxy)
  P->>W: Email + password (server action)
  W->>A: signInWithPassword
  A-->>W: Session
  W-->>P: Set cookies, redirect to safe next path
  P->>W: Next request
  W->>A: getClaims (validate token)
  W->>D: select role from members (RLS: own row)
  D-->>W: Role, or no row
  W-->>P: Page, or /no-access
```

1. A signed-out person opens a page. The proxy redirects to `/sign-in?next=<path>`.
2. The person signs in by password, or by an emailed code (`signInWithOtp`, then `verifyOtp`). Google works only when the flag is on.
3. Supabase Auth returns a session. `@supabase/ssr` stores it in cookies.
4. The server action redirects to `safeNextPath(next)`.
5. On each later request, the proxy refreshes the token when needed.
6. `getViewer()` validates the token and reads the person's `members` row. No row means `/no-access`.
7. A role change takes effect on the next request, because the role is read each time.

### 11.2 URL import

```mermaid
sequenceDiagram
  actor P as Editor
  participant W as Web server (action)
  participant S as Recipe site
  participant D as Postgres
  P->>W: URL (form or /import?url=)
  W->>W: validateImportUrl (https, no IP, no port)
  W->>W: DNS lookup, refuse private addresses
  W->>S: GET (manual redirects, 8 s, 2 MB)
  S-->>W: HTML
  W->>W: extractRecipeFromHtml (JSON-LD)
  W->>W: detectPartialRecipe (paywall or preview)
  W-->>P: Prefilled editor + duplicate warning
  P->>W: Save (saveRecipeAction)
  W->>W: parse lines, match catalog, build rows
  W->>D: rpc save_recipe (as the user)
  D-->>W: Recipe id
  W-->>P: Redirect to the recipe
```

1. An editor or admin enters a URL on `/import`. `readTypedUrl` cleans it.
2. `validateImportUrl` allows only `https` (it upgrades `http`). It refuses credentials, ports, IP literals, and names such as `localhost` or `*.internal`.
3. The server resolves the name. If any returned address is private, loopback, link-local, or a metadata address, it refuses the whole name. This is the SSRF guard.
4. The server fetches with `redirect: 'manual'`. It follows at most 3 redirects and applies the same checks on each hop. One 8 second limit covers every hop and the body. It reads at most 2 MB and only `text/html` or `application/xhtml+xml`. It sends no cookies. Accepted risk: DNS rebinding (see the header of `fetch-page.ts`).
5. `extractRecipeFromHtml` reads the JSON-LD recipe. The page text then goes away. Only the extracted fields continue. It returns null when there is no recipe with a title and an ingredient.
6. `detectPartialRecipe` (pure, in `packages/core`) checks the page and the extracted recipe for a paywall or a preview: `isAccessibleForFree: false` in the JSON-LD, subscribe or sign-in wording beside a recipe with fewer than two steps, or a "this is a preview" marker. With no recipe and a paywall signal, the import fails with the reason `paywalled` and a plain message. With a recipe, the outcome carries `partial: true`.
7. If the page has no recipe (or is paywalled), or the site returns an HTTP error, the action records an `import_failed` item in `attention_items` (best effort). A typo, timeout, or blocked address records nothing.
8. The action checks saved recipes for the same source address and warns about a duplicate. Nothing is saved yet.
9. The person reviews the prefilled editor and presses Save. `saveRecipeAction` parses each ingredient line, matches each item to the catalog, and builds rows. When the import was `partial`, the editor posts a hidden `incomplete` field. For a new recipe, the action then saves with `reviewed: false` and adds a `recipe_incomplete` item that links to the recipe, with `detail.reason` of `preview-only` (best effort). The recipe page shows "This recipe may be incomplete: the site shows only a preview." while that item is open. No schema change is needed.
10. `save_recipe` (security invoker) stores the recipe and replaces its lines in one transaction. A line that the parser doubts, or that has no catalog match, gets `needs_review = true`. A flag never blocks a save.
11. Flagged lines appear in "To fix" (a sub tab of Recipes) through the views `lines_to_fix` and `unmatched_wordings`. The save calls `revalidatePath('/', 'layout')`, so the counts update.

### 11.3 Paprika import

```mermaid
sequenceDiagram
  actor P as Editor
  participant B as Browser
  participant W as Web server (action)
  participant D as Postgres
  P->>B: Choose .paprikarecipes file
  B->>B: Read zip, inflate one entry at a time, keep 12 fields
  loop batches of 15 recipes
    B->>W: importPaprikaBatchAction(batch)
    W->>W: Validate, map again, apply editor rules, skip duplicates
    W->>D: rpc save_recipe (reviewed = false)
    W->>D: insert attention_items for failures (max 10 per batch)
    W-->>B: Counts
  end
```

1. The browser reads the file. It never sends the whole file. Limits cap the file size, entry count, unpacked size, and JSON depth.
2. For each entry, it keeps only the fields the import reads, and drops everything else (such as photos).
3. It sends batches of 15 recipes to a server action.
4. The server does not trust the batch. It validates the shape, maps each recipe again with the core mapper (which strips markup and hidden characters), and applies the editor's rules.
5. It skips a recipe when a saved recipe has the same source address, or the same title and source name.
6. It saves each recipe with `save_recipe` and `reviewed: false`, so the recipe stays "not yet reviewed". Ingredient lines are parsed and matched as in URL import.
7. A recipe that fails records an attention item. The server records at most 10 items per batch and still counts the rest.
8. The person can cancel. A batch already sent still finishes.

### 11.3a Instagram import

```mermaid
sequenceDiagram
  actor P as Editor
  participant B as Browser
  participant W as Web server (action)
  participant I as instagram.com
  participant D as Postgres
  P->>B: Choose export .zip, type collection name
  B->>B: Unpack saved_collections.json only (caps), pick collection
  B->>W: importInstagramPostsAction(post links, start)
  W->>W: Check links (instagram.com /p/ or /reel/), cap 5,000
  W->>D: Find saved recipes with the same source links
  loop up to 50 posts, 1 s apart, 45 s budget per call
    W->>I: GET post page (URL import guard)
    I-->>W: HTML
    W->>W: Caption from meta tags, find ingredient list
    opt Recipe mentioned, no list, one non-Instagram link
      W->>W: URL import of that page (same guard and limits)
    end
    W->>D: rpc save_recipe (to_try, reviewed = false)
    W->>D: insert attention_items for failures (once per link)
  end
  W-->>B: Report: imported, no recipe, failed, where to carry on
```

1. The browser reads only the collections file from the export, with size and ratio caps. The file never leaves the device.
2. The server action checks every link again, skips posts already saved, and fetches each post through `fetchRecipePage`, the URL import's guarded fetch.
3. The caption comes from `og:description` (else `description` or `og:title`). `captionToRecipe` in `@beryl/core` decides recipe, no recipe, or failed.
4. When a caption mentions a recipe but has no list and exactly one link that is not an Instagram link, that page is imported with `importRecipe` instead, and the post link goes in the notes (#251). A recipe is saved like a Paprika recipe. A failure records one `import_failed` item per link. The page sets `maxDuration = 300`. See [Import from Instagram](recipes.md#import-from-instagram).

### 11.4 Fixing a line, same-wording matches, and "Match again with the catalog"

```mermaid
flowchart TD
  line["Flagged line in To fix"] --> a{"Action"}
  a -->|"Looks right"| r1["record_line_correction<br/>(confirmed_right, clears flag)"]
  a -->|"Fix line"| r2["fix_ingredient_line<br/>(updates line, records fixed_reading)"]
  a -->|"Match / New ingredient"| r3["match_ingredient_line or<br/>create_ingredient_for_line"]
  r3 --> alias["Add alias if wording differs"]
  alias --> same["Match every other unmatched,<br/>unfixed line with the same item"]
  btn["Match again with the catalog"] --> re["rematchBatch:<br/>100 lines per press"]
```

1. Each action runs in the web server as the signed-in editor. The server re-parses the stored line text with the current parser. It never uses a reading sent by the browser.
2. **Looks right** calls `record_line_correction` with `confirmed_right`. The record and the flag change together.
3. **Fix line** calls `fix_ingredient_line`. One transaction updates the line, clears the flag, sets `fixed_at`, and records `fixed_reading`.
4. **Match to ingredient** calls `match_ingredient_line`. **New ingredient** calls `create_ingredient_for_line`, which finds or creates the ingredient and then does the same. In one transaction they point the line at the ingredient, clear the flag, record the correction, and add the wording as an alias when it differs from the name.
5. **Same wording.** When the wording is now the ingredient's name or alias, the same call also matches every other line with that `item`, no ingredient, and no `fixed_at`. Those lines get no correction record and no `fixed_at`. A line clears its flag only when `flag_only_unmatched` is true and its latest correction is not `reported_wrong`. The call returns `{alias, also_matched}`.
6. **Match again with the catalog** is a button on the To fix tab. It is for the time after the catalog grows. `rematchLinesAction` reads up to 100 unmatched, unfixed lines. It parses and matches each one again with `planRematch`. It writes only the item, ingredient, and flags. It never changes an amount or unit, and never touches a fixed line. Each write runs under RLS and guards on "still unmatched and unfixed". When lines remain, the form returns a cursor. The person presses again.
7. A saved recipe keeps the reading of a fixed line whose text is unchanged. `save_recipe` rebuilds the lines but copies the fixed reading forward.
8. Every correction goes to `parse_corrections`. That table feeds the export in section 11.8.

### 11.5 Meal planning, cooked log, and suggestions

```mermaid
sequenceDiagram
  actor P as Editor
  participant W as Web server
  participant D as Postgres
  P->>W: Open /plan/add?on=date
  W->>D: household_settings, recipe_cook_stats, recipe_list
  W->>W: rankOptions (recency window, daily shuffle)
  W-->>P: Suggestions + recipe list
  P->>W: Pick a recipe
  W->>D: insert plan_entries
  P->>W: Mark cooked
  W->>D: insert cooked_meals (plan_entry_id)
```

1. The week starts on the household planning day. Dates are household calendar dates from `household_today()`, which uses the household time zone.
2. The picker shows suggestions above the full list. `loadSuggestions` reads the option count and recency window from `household_settings`, and cook dates from `recipe_cook_stats`. `rankOptions` (pure, in `@beryl/core`) puts recipes not cooked within the window first. Ties go to the recipe cooked fewer times, then to a shuffle seeded by the date. The same data on the same day gives the same list.
3. The ranking reads no preferences and no notes. It reads no status.
4. Adding or swapping a meal writes one `plan_entries` row. Removing a meal deletes the row. A side or dessert is a row with `meal_id` set to the main's row (#307). It takes the main's day and slot. The database holds the shape: extras are deleted with their main, an extra cannot have extras, and a main with extras cannot become an extra. The picker orders recipes by course: the wanted course, then recipes with no course, then the rest.
5. A meal is cooked only when a person says so. Marking a planned meal cooked inserts `cooked_meals` with `plan_entry_id`, for the main and its extras in one insert. Logging an unplanned meal inserts a row with a null link. Undo deletes the row.
6. Taking a meal off the plan keeps its cooked record (`on delete set null`). It then counts as unplanned.
7. Plan versus actual compares the two tables for a week (`planVersusActual`). Each meal counts once, by its main. The connector's `get_week_plan` returns the same view. It does not yet group extras with their main (#26).
8. Only admins and editors can use any of this. RLS enforces it.

### 11.6 Grocery sync (designed)

**Status: the contract is designed in #291 and not built.** The Shortcut does not exist yet (#19). The phone spike is open (#124). Treat the contract as unproven.

```mermaid
sequenceDiagram
  actor Adm as Admin
  actor M as Editor
  participant W as Web app
  participant SC as Shortcut (iPhone)
  participant R as Reminders list
  participant F as grocery-sync
  participant D as Postgres
  Adm->>W: Settings, Devices: issue token
  W->>D: insert grocery_devices (name, purpose, SHA-256 hash)
  W-->>Adm: Token, shown once
  M->>W: Recipe or plan: Add to groceries
  W->>D: read recipe lines, catalog kinds, open Beryl lines (as user, RLS)
  W->>W: combine (packages/core), review checklist
  M->>W: Send to list
  W->>D: rpc grocery_queue_send(lines) -> pending lines + recipe links
  SC->>F: POST /v2/pull (Bearer token)
  F->>D: rpc grocery_sync_pull_v2(hash) [secret key]
  D-->>F: Claimed lines (title, notes, url path)
  F-->>SC: items with full URL, summary
  SC->>R: Add each line (title, notes "via Beryl ...", URL)
  SC->>R: Find marked reminders (open + recent completed)
  SC->>F: POST /v2/push (list, scope, items, delivered)
  F->>F: Clean text, drop unmarked items (scope all), read line ids
  F->>D: rpc grocery_sync_push_v2(hash, list, items, delivered)
  D->>D: Line states, one purchase per bought line, list name
  F-->>SC: Counts + summary
  W->>D: Groceries page reads lines by state (as user, RLS)
```

1. An admin or an editor issues a device token at Settings, Devices. The web server makes 32 random bytes, formats `bgs_<base64url>`, stores only the SHA-256 hash, and shows the token once.
2. An admin or editor presses "Add to groceries" on a recipe or on the week plan. The web app reads the recipe lines, the buy-as kind of each catalog ingredient, and the open Beryl lines.
3. `packages/core` combines the lines: one line per ingredient, amounts added where the unit is safe, recipe names kept. The review checklist shows pantry items unticked and kinds that are not set under "Not sure".
4. "Send to list" calls `grocery_queue_send`. It writes `pending` lines and their recipe links in one transaction. A kind picked under "Not sure" is saved to the catalog.
5. The Shortcut pulls. The function claims the lines for this device for 10 minutes and returns each with its title, notes (`via Beryl` and the recipe names), and URL (the recipe or plan page, with the line id).
6. The Shortcut adds the reminders to the list picked at install. Beryl never reads hand-added items.
7. The Shortcut finds the marked reminders and pushes them with the list name. If the phone cannot filter, it sends all items with `scope: "all"`, and the function drops the unmarked ones before the RPC.
8. `grocery_sync_push_v2` moves each line to `on_list`, `bought` (one purchase per line), or `removed`. It stores the reported list name on the device.
9. The Groceries page shows Beryl's lines by state, the device's list name, and a warning when a device reports another list.

Known weak points are listed in section 14.

### 11.7 Claude connector sign-in and a tool call

```mermaid
sequenceDiagram
  participant C as Claude
  participant M as mcp function
  participant A as Supabase Auth
  actor P as Person
  participant W as Web app
  participant D as Postgres
  C->>M: POST (no token)
  M-->>C: 401 + resource_metadata pointer
  C->>M: GET /oauth-protected-resource
  M-->>C: Authorization server = Supabase Auth
  C->>A: Register client, start authorize (PKCE)
  A-->>P: Redirect to /oauth/consent?authorization_id=
  P->>W: Consent page (sign in first if needed)
  W->>A: getAuthorizationDetails / approveAuthorization
  A-->>P: Redirect to the Claude callback with a code
  C->>A: Exchange code for tokens
  C->>M: tools/call + Bearer access token
  M->>M: Verify JWT against JWKS
  M->>D: PostgREST (publishable key + user token)
  D-->>M: Rows allowed by RLS
  M-->>C: JSON with untrusted fields marked
```

1. The owner adds the connector in Claude with the `mcp` endpoint URL.
2. Claude's first call has no token. The function answers `401` and points to the metadata.
3. The metadata names Supabase Auth as the authorization server. Claude registers itself and starts an authorization-code flow with PKCE.
4. Supabase checks the client, callback, and PKCE. It then sends the browser to `<Site URL>/oauth/consent?authorization_id=<id>`.
5. The person signs in if needed, and sees the consent page (section 5.3). They press Approve.
6. The server action returns the browser to the Claude callback with a code. Claude exchanges the code with Supabase for an access token. The token carries a `client_id` claim.
7. For each tool call, Claude sends the token. The function verifies the JWT, then queries PostgREST as that person. RLS limits the result to what the person's role may read.
8. The result is JSON text. Stored free text sits inside `untrusted` objects, after a fixed note.

**Not confirmed:** a live sign-in with Claude (#3 is open). The OAuth server settings are dashboard settings, so the repo cannot prove them. [Connector](connector.md) lists them.

### 11.8 Corrections export to fixtures

```mermaid
flowchart LR
  db[("parse_corrections<br/>fixture_export_lines")] -->|"read-only login, TLS, manual run"| tool["corrections-export"]
  tool -->|"drop rows with addresses/phones, merge, 80/20 split"| files["fixture files in<br/>packages/core/testdata"]
  files --> chk["lint + core typecheck + core tests"]
  chk --> pr["Draft pull request"]
```

1. An owner starts `Export corrections` by hand. There is no schedule.
2. The first job checks that the secret `FIXTURE_EXPORT_DATABASE_URL` exists. Without it, the run ends with a notice.
3. The run stops if an earlier export pull request (`zalimeni/corrections-<n>`) is still open.
4. The tool connects as the `fixture_export` role over verified TLS. It opens one read-only transaction with a 20 second statement timeout. It checks that `current_user` is `fixture_export`.
5. It reads `fixture_export_lines`, which shows only rows marked `exportable`. It reads from one day before the newest exported date, at most 5000 rows.
6. It drops rows with an address, a phone number, or text over 300 characters. It strips hidden characters. It merges rows by the rules in [Corrections export](corrections-export.md).
7. It writes the tuning share (about 80 percent), the blind share (about 20 percent), the unlabelled lines, synonym candidates, a state file, a hash file for the blind set, and a report. The share comes from a hash of the line text.
8. The workflow fails if any other file changed. It runs lint, the core typecheck, and the core tests.
9. It pushes a branch and opens a draft pull request. The report body holds counts only.

### 11.9 Fixture capture

```mermaid
flowchart LR
  list["URL list<br/>(secret or variable)"] --> cap["fixture-capture"]
  cap -->|"robots.txt, 1 page each,<br/>2 per host, 4 s pause"| sites["Recipe sites"]
  cap --> out["captured/<br/>ingredient lines + made-up structure pages"]
  out --> chk["Check: no real address"]
  chk --> br["Push to a new branch"]
```

1. An owner sets `FIXTURE_CAPTURE_URLS` and runs `Capture fixtures` by hand.
2. For each entry the tool reads `robots.txt` and skips disallowed pages. It fetches one page, with at most 2 entries per host and a 4 second pause. It sends an honest user agent and no cookies.
3. It keeps ingredient lines as written, with no link to the recipe.
4. It rebuilds each page's JSON-LD structure with made-up words of the same shape. It replaces every address with `https://example.com/...`.
5. It logs only an index, a category, and a status.
6. The workflow checks that no output holds an address other than `https://example.com`.
7. It commits the outputs to `zalimeni/captured-fixtures-<run>` and pushes. It opens no pull request.

## 12. Trust boundaries and security model

### 12.1 Where untrusted text enters

| Entry point                | Text                                       | Defence                                                                                                 |
| -------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| URL import                 | A recipe page from any web site            | SSRF guard, size and time limits, JSON-LD only, tags stripped, hidden characters removed, field limits. |
| Paprika import             | A file from a person                       | Browser-side caps, field allow list, server re-validation and re-mapping.                               |
| Instagram import           | An export file, then public post captions  | Browser-side zip caps, server link allow list (instagram.com posts), SSRF guard, caption cleaning.      |
| Grocery sync               | Item titles and notes from a phone         | Device token, text cleaning, size limits, no HTML rendering.                                            |
| Forms                      | Recipe text, notes, settings               | Server-side validation, database constraints, React escapes output.                                     |
| Stored text sent to Claude | Anything above, read back by the connector | `untrusted` marking, hidden-character removal, length caps, fixed note, read-only tools.                |
| OAuth callbacks            | `authorization_id`, redirect URLs          | Shape check, allow list, redirect only to the URL Supabase returned.                                    |
| `next` redirect parameter  | A path in the query                        | `safeNextPath()`.                                                                                       |

### 12.2 Keys and where they live

| Secret or key                      | Where it lives                                                                                                        | Who uses it                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Supabase publishable key           | Vercel environment (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). Supabase gives it to Edge Functions.                     | Web app and `mcp`. It is safe in the browser, because RLS protects the data. |
| Supabase secret (service role) key | Supabase function environment only                                                                                    | `grocery-sync` (two RPCs) and `recipes` (four RPCs). No other code reads it. |
| Device tokens                      | Shown once to the admin or editor who issues it, then held in the Shortcut. The database holds only the SHA-256 hash. | `grocery-sync` and `recipes` check the hash.                                 |
| User session tokens                | Cookies set by `@supabase/ssr`                                                                                        | Web app. `mcp` never sees a web session token as valid (no `client_id`).     |
| Connector access tokens            | Held by Claude. Issued by Supabase Auth.                                                                              | `mcp` verifies them against the JWKS.                                        |
| Export database login              | GitHub secret `FIXTURE_EXPORT_DATABASE_URL` (and `..._CA`)                                                            | The `Export corrections` workflow. The role can only read one view.          |
| Capture URL list                   | GitHub secret or variable `FIXTURE_CAPTURE_URLS`                                                                      | The `Capture fixtures` workflow.                                             |

The repo holds no secrets, project references, or project URLs. gitleaks runs as a pre-commit hook and in CI over the full history.

### 12.3 What each role can do

| Role     | Can do                                                                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin`  | Everything an editor can do. Also manage members, and see, rename, and revoke every device.                                                         |
| `editor` | Recipes, imports, To fix, plan, cooked log, household settings, preferences, and the grocery lines. Issue devices, and rename and revoke their own. |

| No row | Nothing. The person sees `/no-access`. |
| `anon` | Nothing. No table privilege. |

The same limits apply to Claude, because the connector acts as the person who approved it.

### 12.4 Boundaries and rules to keep

- Browser to web server: the session cookie. Every server action starts with `requireRole`, and RLS checks again.
- Web server to Postgres: publishable key plus user session. No secret key.
- Phone to `grocery-sync`: device token, hashed. The function calls Postgres with the secret key, but only through two functions that check the hash.
- Phone to `recipes`: device token, hashed. The function calls Postgres with the secret key, but only through four functions that check the hash, the device purpose, and that the issuing member still exists. It fetches pages only through the SSRF guard, and never sends the key there.
- Claude to `mcp`: an OAuth JWT checked against the JWKS. The function calls Postgres as the person.
- Do not add a code path that uses the secret key in the web app.
- Do not grant `service_role` a table right. Give a server job a `security definer` function that checks its caller, and grant `execute` on that function to `service_role`.
- Never render stored text as HTML.
- A stored recipe is untrusted even when a household member typed it. The connector treats all stored free text as untrusted.

Threat documents: [Security headers](security.md) and [Connector threat model](connector-threats.md). Also read [Sign-in and roles](auth.md).

## 13. Environments and configuration

- **Production only.** There is one Supabase project and one Vercel production deployment. There is no staging environment. A migration applies to production on merge.
- **Previews.** Vercel builds a preview for each pull request. A preview runs the new web code. [Deploy](deploy.md) says to set the variables for both Production and Preview. **Not confirmed:** which Supabase project the Preview variables point to. If they point at production, a preview talks to the production database.
- **Local.** Copy `apps/web/.env.example` to `apps/web/.env.local`. Never commit it.

Variables (names only):

| Name                                                         | Where                                               | Purpose                                                                      |
| ------------------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                   | Vercel, local                                       | Supabase project base URL. Required.                                         |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                       | Vercel, local                                       | The publishable key. Required.                                               |
| `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED`                            | Vercel, local                                       | Google sign-in is on only when the value is exactly `true`. Optional.        |
| `SUPABASE_URL`                                               | Supabase gives it to both functions                 | The project URL inside a function.                                           |
| `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_ANON_KEY`             | Supabase gives them to `mcp`                        | The publishable key (new style, or the legacy key).                          |
| `SUPABASE_SECRET_KEYS`, `SUPABASE_SERVICE_ROLE_KEY`          | Supabase gives them to `grocery-sync` and `recipes` | The secret key (new style, or the legacy key).                               |
| `MCP_RESOURCE_URL`, `MCP_AUTH_ISSUER`, `MCP_ALLOWED_ORIGINS` | Supabase secret store, optional                     | Override the endpoint URL, the token issuer, or the allowed browser origins. |
| `FIXTURE_EXPORT_DATABASE_URL`, `FIXTURE_EXPORT_DATABASE_CA`  | GitHub secrets                                      | The export login and its CA.                                                 |
| `FIXTURE_CAPTURE_URLS`                                       | GitHub secret or variable                           | The capture list.                                                            |
| `CORRECTIONS_EXPORT_REPO`, `CORRECTIONS_EXPORT_BASE`         | GitHub variables, optional                          | Where the export pull request goes.                                          |

Next.js inlines `NEXT_PUBLIC_` values at build time. Redeploy after you change one. The web app does not read `SUPABASE_SECRET_KEY`. [Configuration](configuration.md) lists the web variables. It does not list the function or workflow names. See this page for them.

Related pages: [Configuration](configuration.md), [Deploy](deploy.md).

## 14. Known gaps and planned work

The roadmap is issue #36. The "MVP cut" section sets the order. This list is short. Use the roadmap for the full list.

**Owner phone session (the main blocker for groceries)**

- #131 Try a real Paprika export on an iPhone.
- #138 Measure URL import against twenty real links from the deployed app.
- #2 and #124 Test the Shortcuts spike on a real phone.
- #3 Live sign-in test of the connector.

**Groceries** (order from #291; the roadmap #36 holds it too)

- #291 Design `v2`: Beryl sends its own lines, knows only those. The owner decided the open choices on 21 Nov; see [Grocery sync](grocery-sync.md#decisions-21-nov).
- #293 Buy-as kind on catalog ingredients, with starter values. #294 Combine logic in `packages/core`. #303 Remove the groceries role; give devices a purpose. Then #295 The `v2` tables.
- #296 The send function. #126 `v2` pull with claims. #125 `v2` push with one purchase per line.
- #22 Review step from a recipe. #127 `v2` routes in the Edge Function, and refuse an empty push.
- #297 Groceries page for Beryl lines. #298 List name per device and the warning. #299 Add the week from the plan. #304 Buy-as override in the recipe editor. #300 Removed `v1` (29 Nov).
- #19 The `v2` Shortcut and its guide. #145 Sync health. #153 Rate limit per device token.
- After the MVP: #146 purchase history (Beryl lines only), #21 stock hints. #20 is closed: lines carry their catalog ingredient.

**Claude connector**

- It is read only. #27 adds write tools and #28 adds the capture inbox. #63 covers protection against hidden instructions in stored text. Update [Connector threat model](connector-threats.md) when a write tool lands.
- #29 Suggestions queue. #30 Weekly planning task for Claude. #37 A chat skill.

**Planning and insight**

- #237 and #239 Plan and cooked log polish. #241 Mark favourites from cook frequency.
- Preferences and notes are stored but no planner or connector tool reads them yet.
- #31 Nutrition estimates and gaps over time. The catalog has the columns, but no feature uses them.

**Security and operations**

- #208 Enforce the CSP with a script nonce.
- #17 Backup and restore drill (deferred by the owner).
- #228 Revoke direct calls to `resolve_ingredient_line`. #231 Test rematch writes under RLS.
- #161 Decide on emails and blind sets before the repo goes public.
- Accepted risk: DNS rebinding in URL import and in `recipes`.
- A grocery-sync device token can also add recipes through `recipes`. A per-device scope is not built.
- There is no staging environment.

## 15. Where to read next

| Topic                    | Page                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Product journeys         | [journeys.md](journeys.md)                                                                                                 |
| Navigation and the shell | [navigation.md](navigation.md), [design.md](design.md)                                                                     |
| Sign-in, roles, setup    | [auth.md](auth.md)                                                                                                         |
| Recipes and import       | [recipes.md](recipes.md)                                                                                                   |
| To fix                   | [needs-attention.md](needs-attention.md)                                                                                   |
| Parser and catalog       | [ingredient-parsing.md](ingredient-parsing.md), [ingredient-catalog.md](ingredient-catalog.md)                             |
| Corrections and fixtures | [corrections.md](corrections.md), [corrections-export.md](corrections-export.md), [fixture-capture.md](fixture-capture.md) |
| Settings and preferences | [preferences.md](preferences.md)                                                                                           |
| Plan and cooked log      | [plan.md](plan.md), [cooked-log.md](cooked-log.md)                                                                         |
| Grocery sync             | [grocery-sync.md](grocery-sync.md)                                                                                         |
| Add recipes              | [add-recipes.md](add-recipes.md)                                                                                           |
| Connector                | [connector.md](connector.md), [connector-threats.md](connector-threats.md)                                                 |
| Security headers         | [security.md](security.md)                                                                                                 |
| Configuration and deploy | [configuration.md](configuration.md), [deploy.md](deploy.md)                                                               |
| Install on iPhone        | [install.md](install.md)                                                                                                   |
| Voice for in-app text    | [voice.md](voice.md)                                                                                                       |
