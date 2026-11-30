# Testing

Beryl has two kinds of tests.

- **Unit and database tests** use Vitest. `pnpm test` runs them. They need no network. See `AGENTS.md`.
- **Browser tests** use Playwright. They sign in to a running copy of the app and click through the main journeys. This page covers them.

The browser tests never touch production. They run against a Vercel preview that points at a Supabase preview branch, or against a local stack.

## How it works

1. A pull request opens. The Supabase GitHub integration creates a **preview branch**: a separate database with every migration applied, then `supabase/seed.sql`.
2. Vercel builds a **preview** of the pull request. The Supabase Vercel integration gives the preview the keys of that branch (`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
3. Vercel protects previews. The tests pass **Protection Bypass for Automation**: the secret goes in the `x-vercel-protection-bypass` header. The `test` fixture in `apps/web/e2e/helpers.ts` adds it only to requests for the `E2E_BASE_URL` origin. Requests to other origins, such as Supabase picture URLs, get no bypass header (#480). Until the bypass cookie (`_vercel_jwt`) is set, a same-origin request that redirects to another origin re-sends the header. Journeys must not follow external redirects. Every spec must import `test` and `expect` from `./helpers`: ESLint (`no-restricted-imports` on `apps/web/e2e/**/*.e2e.ts`) fails a direct `@playwright/test` import of them. `e2e/bypass.test.ts` checks which URLs get the header. The `@smoke` test in `smoke.e2e.ts` records real requests and checks that no other origin received it. The CSP lets pages request few other origins, so that test covers only the cross-origin requests that occur.
4. When a preview deployment succeeds, Vercel sends a `repository_dispatch` event of type `vercel.deployment.success`. `.github/workflows/e2e.yml` runs on it. It tests the `url` from the payload.
5. The workflow uploads a JUnit summary and failure screenshots as artifacts. Download them from the workflow run.

The workflow skips, and passes, with a notice while the `VERCEL_AUTOMATION_BYPASS_SECRET` secret of the `e2e` environment is not set.

### The trigger and the guard

GitHub runs a `repository_dispatch` workflow only if the workflow file is on the default branch. It runs that file from the default branch. So a fork cannot add or change the workflow that handles this event. The run uses the workflow of `main`, so it does not appear as a check on the pull request. Look for it under the Actions tab.

The payload comes from Vercel, but it names a project, a commit, a branch, and a URL. The workflow does not trust them. The first job, `guard`, runs before any checkout. It has no environment and no secrets, and its token is read-only. It uses only `gh api` and shell. It lets the run go on only if all of these are true:

- `client_payload.project.id` equals the `VERCEL_PROJECT_ID` repository variable. If the variable is empty, the guard skips with a notice.
- `client_payload.environment` is `preview`. For any other value the guard writes a notice and the run skips. Production is never tested. Vercel does not document the allowed values. If E2E always skips with "environment is not preview", check what Vercel sends and fix the check.
- `client_payload.git.sha` is 40 hex characters.
- `client_payload.git.ref` is a safe branch name.
- `GET /repos/{repo}/branches/{ref}` returns the same commit as `git.sha`. So the commit is the current head of a branch in this repository. A fork commit is not.
- `client_payload.url` is `https://<host>.vercel.app`.

Any error fails the job. The next job, `e2e`, needs `guard`, runs in the `e2e` environment, checks out the validated commit only, and gets the validated URL. Untrusted values pass only through environment variables. The bypass secret is set only on the steps that need it.

The `e2e` environment limits deployment branches to "Selected branches and tags" with exactly `main`. It has no required reviewer, so no one clicks per run. This event runs on the default branch, so it passes.

### Trust boundary

The guard proves that the commit is the head of a branch in this repository. It does not prove that a person read the code. Anyone or any app with `contents: write` in this repository can create a branch, and so can pass the guard. That includes collaborators, Dependabot, and the Vercel app. Their code then runs with the bypass secret.

- **Never push a fork's commits to a branch here** without reading them first.
- **Vercel Git Fork Protection** stays on. Never authorize a fork deployment before you read `.github/**`, `package.json`, the lockfile, and the scripts.
- **Turn off the Vercel `deployment_status` events.** This is a required security step when this change merges. That old event runs the workflow files of the deployed commit, so a fork could use it. `repository_dispatch` events must be on.
- **A ruleset on `main`.**
- #408 is still open: the fixture secrets must move into an environment.

### Why there are no traces

Playwright traces record request headers and cookies. The tests send `x-vercel-protection-bypass` and `x-vercel-set-bypass-cookie`, so a trace holds the secret. In a public repository, any signed-in user can download artifacts. So (#409):

- `trace` is `off` in `apps/web/playwright.config.ts`. Do not turn it on in CI.
- CI makes no HTML report. It writes `e2e-results/junit.xml`. The upload has that file and the failure screenshots.

- Before upload, a step fails the job if the output has a zip, har, trace, or video file, or the secret value. It does not print the value. The upload is an allowlist: `junit.xml`, `.png` files, and `error-context.md`.

To debug a failure with a trace, run the tests on your own machine.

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

The journeys that sign in write to the database. They run only when `E2E_ALLOW_WRITES=true`. In CI the workflow sets it only when the repository variable `E2E_ALLOW_WRITES` is `true`. Set that variable only after Supabase branching is on, so each preview has its own database. Without branching, a preview uses the production database, and the journeys must not run there. Never set it for production. The smoke tests need no sign-in and write nothing.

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
4. **GitHub, environments:** under Settings, Environments, create `e2e` and `fixtures`. On `fixtures`, set the required reviewer to the owner and leave "Prevent self-review" off. On `e2e`, add no required reviewer (step 5 sets its branches).
5. **GitHub, secrets:** in `e2e`, set the deployment branches to "Selected branches and tags" with exactly `main`, and add no required reviewer. Add the repository variable `VERCEL_PROJECT_ID` (Settings, Secrets and variables, Actions, Variables) with the Vercel project id. Move `VERCEL_AUTOMATION_BYPASS_SECRET` into `e2e`. Move `FIXTURE_CAPTURE_URLS`, `FIXTURE_EXPORT_DATABASE_URL`, and `FIXTURE_EXPORT_DATABASE_CA` into `fixtures`. Then delete all four repository-level secrets. Rotate the bypass secret in Vercel after this change merges, because older runs may have uploaded traces that hold it (#409), and because they sent it to other origins (#480). Add this to `owner-todo.md`. Until you move them, behaviour is unchanged.
6. **GitHub, Vercel, rules:** turn on Vercel Git Fork Protection, and add a ruleset on `main`.
7. **Vercel:** in the project Settings, Git, turn off the `deployment_status` Events toggle when this merges. This is a required security step. Check that Vercel sends `repository_dispatch` events for the project before the first run. This page does not confirm where that is set.
8. Optional, for agents in a cloud session: set the same secret in the session environment.

Cost: a preview branch bills by the hour while it exists. Branches pause or go when the pull request closes.

## Sources

- Supabase [branching](https://supabase.com/docs/guides/deployment/branching/working-with-branches) and [seeding](https://supabase.com/docs/guides/local-development/seeding-your-database).
- Vercel [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation).
- GitHub [`repository_dispatch` event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#repository_dispatch).
- Vercel [repository dispatch events](https://vercel.com/docs/git/vercel-for-github) and the payload types in [vercel/repository-dispatch](https://github.com/vercel/repository-dispatch).
