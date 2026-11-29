# Beryl

Beryl is a family meal planner and grocery manager. It helps a household plan meals, keep a shopping list, and see what it eats over time. It is mobile-first and works on desktop too.

## Architecture

- **Web app:** Next.js (App Router) in `apps/web`, deployed on Vercel.
- **Backend:** Supabase provides Postgres, Auth, Edge Functions, and cron. Migrations and functions live in `supabase/`.
- **Shared logic:** `packages/core` holds pure domain code such as parsers and ranking.
- **AI:** An AI agent reaches the app only through an MCP connector. The app makes no direct AI API calls.

Everything is TypeScript, managed as a pnpm workspace.

## Local setup

You need Node.js 22.12 or newer and [pnpm](https://pnpm.io/installation).

```bash
git clone <repository-url>
cd beryl
pnpm install
cp apps/web/.env.example apps/web/.env.local   # then fill in the values
pnpm --filter @beryl/web dev
```

See [docs/configuration.md](docs/configuration.md) for each variable. Never commit real values.

The dev server runs at http://localhost:3000.

### Install the commit hooks

Install the hooks once per clone. They check staged files with Prettier and ESLint, and scan for secrets. A commit with an error fails.

```bash
pip install pre-commit
pre-commit install
```

Run `pnpm install` first. The Prettier and ESLint hooks use the repo's own copy of each tool. To check every file by hand, run `pre-commit run --all-files`.

## Commands

Run these from the repo root.

| Command          | What it does                  |
| ---------------- | ----------------------------- |
| `pnpm lint`      | Run ESLint and check Prettier |
| `pnpm typecheck` | Run the TypeScript compiler   |
| `pnpm test`      | Run Vitest in every package   |
| `pnpm build`     | Build every package           |
| `pnpm format`    | Fix formatting with Prettier  |

## Contributing

Read `AGENTS.md` for conventions, including commit and branch rules.
