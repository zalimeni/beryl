# Configuration

The app reads all configuration from environment variables or the Supabase secret store.

## The rule

No values go in the repo. This covers keys, tokens, project references, and URLs. It also covers values that are technically public, such as the Supabase publishable key and project URL.

Two checks enforce the rule:

- A pre-commit hook runs gitleaks on each commit.
- CI runs gitleaks over the full git history on every pull request and every push to `main`.

If a real value is ever committed, treat it as leaked. Rotate it first. Then remove it from history.

## Variables

| Variable                               | Client-safe | Required |
| -------------------------------------- | ----------- | -------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Yes         | Yes      |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes         | Yes      |
| `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED`      | Yes         | No       |

- **`NEXT_PUBLIC_SUPABASE_URL`** is the base URL of the Supabase project.
- **`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`** is the Supabase publishable key. Row Level Security protects data when this key is used.

- **`NEXT_PUBLIC_AUTH_GOOGLE_ENABLED`** turns Google sign-in on. It is on only when the value is exactly `true`. If it is unset, or has any other value, Google sign-in is off. The default is off. See [Sign-in and roles](auth.md#google-sign-in). Next.js inlines this value at build time, so redeploy after you change it.

The web app does not use the Supabase secret key. Everything runs on the publishable key, as the signed-in user, so Row Level Security applies to every request. Earlier versions read `SUPABASE_SECRET_KEY` to send member invites. That code is gone. Remove the variable from Vercel and from `.env.local`. If a future feature needs a server-only secret, add it to `apps/web/lib/env/server.ts` and read it only in files that import `server-only`.

Client-safe means the value may reach the browser. Next.js sends any variable that starts with `NEXT_PUBLIC_` to the browser. Never put a secret in a variable with that prefix.

These names match the variables that the Vercel and Supabase integration adds to a Vercel project. The integration also adds other variables, such as `SUPABASE_SECRET_KEY` and `POSTGRES_URL`. The app does not read them. If the integration keeps adding the secret key, it does no harm, because no code reads it.

## Where to set each value

| Where                   | How                                                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Local development       | Copy `apps/web/.env.example` to `apps/web/.env.local`. Replace each placeholder. Git ignores `.env.local`.                              |
| Vercel preview          | Set the variables in the Vercel project settings, scoped to the Preview environment. The Vercel and Supabase integration can sync them. |
| Vercel production       | Set the variables in the Vercel project settings, scoped to the Production environment. The integration can sync them.                  |
| Supabase Edge Functions | Use the Supabase secret store. Run `supabase secrets set NAME=value`, or use the dashboard. Do not put secrets in function code.        |

The Supabase secret store is separate from Vercel. An Edge Function does not see Vercel variables. Supabase also adds some variables to Edge Functions by default. Check the Supabase docs for the current list before you set your own.

## How the app checks values

The web app validates variables in `apps/web/lib/env/`.

- Use `getClientEnv()` in code that may run in the browser.
- Use `getServerEnv()` in server-only code. It throws if called in the browser. Today it returns the same variables as `getClientEnv()`.

Validation is lazy. It runs the first time code calls one of these functions. It does not run when a file is imported. This lets `pnpm build` and `pnpm lint` pass in CI, where no real values exist.

When a required value is missing, the call throws an error. The error names each missing variable. It never prints a value.

Code that needs a value must call `getClientEnv()` or `getServerEnv()` at request time. Do not call them at the top level of a module. A top-level call would run during the build and fail.

## Secret scanning

Install the pre-commit hooks once:

```bash
pip install pre-commit && pre-commit install
```

The same hooks also run a few small file checks (trailing whitespace, final newline, YAML syntax, large files, and merge conflict markers) and two checks that use the repo's own pnpm install, so run `pnpm install` first:

- The Prettier hook runs `prettier --check` on the staged files. It only checks. Run `pnpm format` to fix what it reports.
- The ESLint hook runs ESLint with no warnings allowed on staged TypeScript and JavaScript files.

These two are not about secrets. They give the same answer as `pnpm lint`, earlier.

Run a scan of the whole history by hand with [gitleaks](https://github.com/gitleaks/gitleaks):

```bash
gitleaks git --redact --verbose .
```

The repo has no `.gitleaks.toml`. Add one only to silence a proven false positive. Keep each allowlist entry narrow. Add a comment that says why.
