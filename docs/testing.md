# Testing

Beryl has two kinds of tests.

- **Unit and database tests** use Vitest. `pnpm test` runs them. They need no network. See `CLAUDE.md`.
- **Browser tests** use Playwright. They sign in to a running copy of the app and click through the main journeys. This page covers them.

The browser tests never touch production. They run against a Vercel preview that points at a Supabase preview branch, or against a local stack.

## How it works

1. A pull request opens. The Supabase GitHub integration creates a **preview branch**: a separate database with every migration applied, then `supabase/seed.sql`.
2. Vercel builds a **preview** of the pull request. The Supabase Vercel integration gives the preview the keys of that branch (`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
3. Vercel protects previews. The tests pass **Protection Bypass for Automation**: the secret goes in the `x-vercel-protection-bypass` header.
4. When Vercel reports the preview as ready, GitHub sends a `deployment_status` event. `.github/workflows/e2e.yml` runs for state `success` and environment `Preview`. It tests the deployment's `target_url`.
5. The workflow uploads the HTML report and the traces as artifacts. Download them from the workflow run.

The workflow skips, and passes, with a notice while the `VERCEL_AUTOMATION_BYPASS_SECRET` repository secret is not set.

### Forks

For `deployment_status`, GitHub takes the workflow file from the deployed commit. So a pull request from a fork that Vercel builds could carry its own `e2e.yml`, `package.json` scripts, or tests, and try to read the bypass secret. The secret opens every protected deployment of the project.

This is wider than this workflow. Any fork commit that gets a `deployment_status` event can add its own workflow, reach every repository-level secret, and request a write token. The primary controls are Vercel Git Fork Protection (so fork commits do not deploy without approval) and environment-scoped secrets. That wider work is tracked in #408. Playwright traces in artifacts are tracked in #409.

What this workflow does:

1. **Guard job.** It runs first, with no environment and no secrets, and uses only `gh api` with `GITHUB_TOKEN` (`contents: read`, `pull-requests: read`). It allows the deployed commit only if it heads a branch of this repository or is the head of a pull request from this repository. Any lookup or parse failure skips. The E2E job needs it, so an honest fork commit skips with no approval and before checkout.
2. **Environment `e2e`.** The E2E job declares it. Once the secret is an environment secret, a workflow that does not name the environment cannot read it, and required reviewers can stop a run that does. While reviewers are on, each own-branch run needs one approval.
3. **Step-scoped secret.** The bypass secret is given only to the step that runs the journeys, not the whole job. This is hygiene, not a fork defence: fork code runs in checkout and `pnpm install`, and can edit the workflow.

The guard is only as good as the workflow file, and a fork can edit it away. Only the environment with required reviewers, plus Vercel Git Fork Protection, hold against that. Until the owner does the environment step (see the owner steps), a hostile fork workflow can still read the repository secret. While the repository is private, only our own branches deploy, which is today's case.

## The seed

`supabase/seed.sql` adds synthetic data only:

- Two test people, one for each role: `e2e-admin@example.test` and `e2e-editor@example.test`. Each has a member row. (A third, `e2e-groceries@example.test`, went with the groceries role in #303. The seed removes that account if it is there and has no member row.)
- Three made-up recipes with ingredient lines, titled "Test lentil soup", "Test tray bake", and "Test bean salad".
- The household settings row, if missing.

**The test passwords are public and test-only.** They are in `apps/web/e2e/people.ts` and `supabase/seed.sql`: `beryl-e2e-admin-test` and `beryl-e2e-editor-test`. They exist only on preview branches and local stacks. Set `E2E_ADMIN_PASSWORD` and `E2E_EDITOR_PASSWORD` to use others, and change the seed to match.

### Why the seed cannot reach production

- The Supabase docs say a preview branch is seeded once, when it is created, from `./supabase/seed.sql` by default. They say persistent branches are seeded only when seeding is enabled in the config. The docs do not say whether the production project is seeded when a pull request merges. **Not confirmed.** The owner should check that the merge deployment does not run the seed (see the owner steps).
- `supabase/config.toml` declares no seed settings for production. Production data that the app needs ships as a migration.
- The seed adds the test people only to an empty `auth.users`. It adds the recipes and the settings row only when those test people exist. An empty `recipes` table is not enough, because production has one today. So on a database with real accounts, the seed adds nothing.

## The journeys

They are in `apps/web/e2e/`. They run in a phone-sized Chromium.

| Journey                                                 | File              |
| ------------------------------------------------------- | ----------------- |
| The sign-in page renders (read-only smoke)              | `smoke.e2e.ts`    |
| A signed-out visit goes to sign-in (read-only)          | `smoke.e2e.ts`    |
| The editor signs in and sees five tabs                  | `journeys.e2e.ts` |
| The editor adds a recipe by hand                        | `journeys.e2e.ts` |
| The editor plans a meal and marks it cooked             | `journeys.e2e.ts` |
| An editor may open Devices and pick what a token is for | `journeys.e2e.ts` |
| A recipe draft stays after signing out                  | `journeys.e2e.ts` |

**URL import is not tested yet.** A preview cannot reach a fixture page without a live third-party site, and the import fetches from the server, so a page on the test machine is out of reach. Add that journey when there is a fixture host the preview can reach.

The journeys that sign in write to the database. They run only when `E2E_ALLOW_WRITES=true`. The workflow sets it. Never set it for production. The smoke tests need no sign-in and write nothing.

## Run the tests locally

Install the browser once: `pnpm --filter @beryl/web exec playwright install chromium`. To use a Chrome you already have, set `E2E_CHROME_PATH`.

Against a preview:

```bash
export E2E_BASE_URL=<the preview URL>
export VERCEL_AUTOMATION_BYPASS_SECRET=<the secret>   # from your shell, never the repo
export E2E_ALLOW_WRITES=true
pnpm --filter @beryl/web e2e
```

Against a local stack (`supabase start` applies the migrations and the seed; run the web app with its keys):

```bash
pnpm --filter @beryl/web dev     # in one terminal
E2E_ALLOW_WRITES=true pnpm --filter @beryl/web e2e
```

To run only the read-only checks, which are safe against any site: `pnpm --filter @beryl/web e2e --grep @smoke`.

| Variable                          | Meaning                                                   | Default                 |
| --------------------------------- | --------------------------------------------------------- | ----------------------- |
| `E2E_BASE_URL`                    | The site to test.                                         | `http://localhost:3000` |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Sent as `x-vercel-protection-bypass`. Not needed locally. | none                    |
| `E2E_ALLOW_WRITES`                | `true` to run the journeys that sign in.                  | off                     |
| `E2E_*_PASSWORD`                  | Test passwords for admin, editor, and groceries.          | the test defaults       |
| `E2E_CHROME_PATH`                 | Use this Chrome.                                          | Playwright's Chromium   |

An agent in a cloud session can run the same commands. Put the secret in the session environment, not in chat.

## Owner steps

1. **Supabase dashboard:** turn on Branching for the GitHub integration, so each pull request gets a preview branch. Check that production is not seeded when a branch merges.
2. **Supabase dashboard:** connect the Vercel integration so previews get the branch keys. Check that Auth on preview branches allows email and password sign-in.
3. **Vercel:** in the project's Deployment Protection settings, create a Protection Bypass for Automation secret.
4. **GitHub:** add that secret to the repository's Actions secrets as `VERCEL_AUTOMATION_BYPASS_SECRET`.
5. **GitHub, fork safety:** create the environment `e2e` (Settings, Environments). Move `VERCEL_AUTOMATION_BYPASS_SECRET` from the repository secrets into it. Add yourself as a required reviewer, and limit deployment branches if you like. Then rotate the secret in Vercel. Do this before the repository goes public.
6. Optional, for agents in a cloud session: set the same secret in the session environment.

Cost: a preview branch bills by the hour while it exists. Branches pause or go when the pull request closes.

## Sources

- Supabase [branching](https://supabase.com/docs/guides/deployment/branching/working-with-branches) and [seeding](https://supabase.com/docs/guides/local-development/seeding-your-database).
- Vercel [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation).
- GitHub [`deployment_status` event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#deployment_status).
