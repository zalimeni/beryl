# Deploy

The web app runs on Vercel. The database runs on Supabase. This page says how to set up a new Vercel project for this repo from zero.

Never put real project IDs, URLs, domains, keys, or team names in the repo. See [Configuration](configuration.md).

## Vercel project settings

Create the project from the GitHub repository. Then check each setting.

| Setting                     | Value                                           |
| --------------------------- | ----------------------------------------------- |
| Framework preset            | Next.js                                         |
| Root directory              | `apps/web`                                      |
| Include files outside root  | On (the app needs `packages/core`)              |
| Install command             | Default. Vercel detects pnpm from the lockfile. |
| Build command               | Default (`next build`)                          |
| Node.js version             | 22.x or newer                                   |
| Production branch           | `main`                                          |
| Preview deployments         | On for every pull request                       |
| Environment variables (all) | Set for Production and Preview                  |

The root directory and the "include files outside root" setting matter most. If the root directory is wrong, the build cannot find the app. If Vercel cannot see files outside `apps/web`, the build cannot find `@beryl/core`.

The repo sets the functions region in `apps/web/vercel.json`. The value is `cle1`. Change that file to move the functions. Put the region near the Supabase database.

## Deploy flow

- A push to `main` deploys to production.
- A pull request gets its own preview deployment and URL.

## Environment variables

Set these in the Vercel project settings. This page lists names only.

| Name                                   | Required |
| -------------------------------------- | -------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Yes      |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes      |
| `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED`      | No       |

You can type the two required values, or sync them with the Vercel and Supabase integration. Next.js inlines `NEXT_PUBLIC_` values at build time. Redeploy after you change one. See [Configuration](configuration.md) for what each variable does.

## Check a new project

1. Open a pull request. Wait for the preview deployment.
2. Open the preview URL. Check that the sign-in page loads.
3. Merge the pull request. Check that the production deployment succeeds.

## Supabase migrations

The Supabase GitHub integration applies migrations. Vercel does not.

1. In the Supabase dashboard, open the project settings and connect the GitHub repository.
2. Set the Supabase directory to `supabase`.
3. Set the production branch to `main`.
4. Turn on deploy to production.

When a pull request merges to `main`, Supabase applies each new file in `supabase/migrations/` to the production database. It also deploys each Edge Function that `supabase/config.toml` declares. See [Grocery sync](grocery-sync.md#deploy). Migrations apply in filename order. See [supabase/README.md](../supabase/README.md) for naming rules.

Never edit a migration that has been applied. Add a new one.

After a migration that grows the ingredient catalog, sign in as an admin or editor, open the To fix tab of Recipes, and press "Match again with the catalog" until the message says no lines are left to check. See [Needs attention](needs-attention.md#match-again-with-the-catalog).
