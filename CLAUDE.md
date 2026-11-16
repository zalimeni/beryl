# CLAUDE.md

Guidelines for AI assistants working in Beryl.

## Project overview

Beryl is a family meal planner and grocery manager. It helps the household plan meals, keep a shopping list, and see what they eat over time.

The app is written in TypeScript throughout.

## Architecture

- The web app is mobile-first and works well on desktop. It runs on Vercel.
- The backend is Supabase. It provides Postgres, Auth, Edge Functions, and cron.
- An AI agent reaches the app only through an MCP connector.
- The app makes no direct AI API calls. Do not add any.
- Shared domain logic lives in `packages/core`. It is pure code with no side effects.

## Commands

Run these from the repo root.

```bash
pnpm install        # install dependencies
pnpm lint           # ESLint and Prettier check
pnpm typecheck      # TypeScript check in every package
pnpm test           # Vitest in every package
pnpm build          # production build
pnpm format         # fix formatting with Prettier
```

Run a command in one package with `pnpm --filter <name> <script>`. For example, run `pnpm --filter @beryl/web dev` to start the dev server.

## Directory structure

```
beryl/
├── apps/
│   └── web/            # Next.js App Router app (@beryl/web)
├── packages/
│   └── core/           # pure domain logic: parsers, ranking (@beryl/core)
├── supabase/
│   ├── migrations/     # SQL migrations
│   └── functions/      # Edge Functions and scheduled jobs
├── docs/
│   └── spikes/         # notes from time-boxed investigations
└── .github/workflows/  # CI
```

`pnpm-workspace.yaml` covers `apps/*` and `packages/*` only.

## TypeScript conventions

- Use pnpm. Do not use npm or yarn.
- Keep TypeScript strict mode on. Do not weaken it.
- Write tests with Vitest.
- Put a test beside its source file. Name `foo.ts` and `foo.test.ts` together.
- Prefer table-driven tests. Use `it.each`.
- Keep pure logic in `packages/core`. Keep framework code in `apps/web`.
- Handle errors on purpose. Do not swallow them.
- Keep functions short and focused.
- Keep dependencies minimal. Prefer the standard library.
- Run `pnpm format` before you commit.

## Task planning with beads

This project breaks work into beads. Each GitHub issue is one bead.

1. Keep each issue small. One focused session should finish it.
2. Make each issue testable. State how to verify it.
3. Work dependent issues in order. Work independent issues in parallel.
4. Stay on the current issue.
5. When you find other work, file a new issue. Do not fix it inline.

Resist the urge to fix things while you are in there. Scope creep derails beads.

## Design principles

1. Preferences and household tendencies are data in the database. Never hard-code them.
2. Keep secrets out of the repo. This includes tokens, project references, URLs, and public keys. Read them from the environment or the Supabase secret store.
3. Keep personal details out of the repo. This covers code, issues, seed data, and fixtures. The project may be open-sourced.
4. Run everything that needs no AI on Supabase or Vercel. Do not add other infrastructure.
5. In-app prose speaks lightly in the voice of a warm northern English house cook. Labels, errors, and security text stay plain. Follow `docs/voice.md`.

## GitHub rules

- GraphQL is not available in cloud agent sessions. Use REST through `gh api`.
- `gh pr create` does not work for the same reason. Open pull requests with `gh api -X POST repos/{owner}/{repo}/pulls`.
- When an issue depends on another, set a native blocked-by link. Send `POST /repos/{owner}/{repo}/issues/{number}/dependencies/blocked_by` with the body `{"issue_id": <id of blocking issue>}`. Use the blocking issue's `id`, not its number.
- Also keep a "Depends on" list in the issue body.
- Issue #36 is the roadmap. Add every new issue to it.

## Git rules

- Write commits in Conventional Commits format.
- Keep the subject to 50 characters or fewer. Use the imperative mood.
- Wrap the body at 72 characters.
- Keep commits atomic.
- Prefix branch names with `zalimeni/`.
- Open pull requests as drafts.

## Before you finish

1. Run `pnpm lint`.
2. Run `pnpm typecheck`.
3. Run `pnpm test`.
4. Run `pnpm build`.
5. Fix every failure before you push.
