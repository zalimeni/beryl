# AGENTS.md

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
│   └── web/                  # Next.js App Router app (@beryl/web)
├── packages/
│   ├── core/                 # pure domain logic: parsers, ranking (@beryl/core)
│   └── db/                   # database tests on in-process Postgres (@beryl/db)
├── tools/
│   ├── check-migrations/     # CI check for migration order and immutability (@beryl/check-migrations)
│   ├── corrections-export/   # turns parse corrections into fixtures (@beryl/corrections-export)
│   ├── db-types/             # generates database types from the migrations (@beryl/db-types)
│   └── fixture-capture/      # collects anonymized fixture lines (@beryl/fixture-capture)
├── spikes/                   # frozen code from past investigations
├── supabase/
│   ├── migrations/           # SQL migrations
│   └── functions/            # Edge Functions and scheduled jobs
│       ├── grocery-sync/     # iOS Shortcut sync
│       └── mcp/              # MCP connector
├── docs/                     # one page per feature; docs/README.md is the index
└── .github/workflows/        # CI
```

`pnpm-workspace.yaml` covers `apps/*`, `packages/*`, and `tools/*`.

`spikes/` is not in the workspace. It is frozen. Do not edit it. `docs/spikes/` holds the written notes for those investigations.

## Where things go

- Put a database rule in a migration. Test it in `packages/db`.
- Put pure logic in `packages/core`.
- Put query and mutation modules in `apps/web/lib/<feature>/`.
- Put server actions in `apps/web/app/(app)/<feature>/actions.ts`.
- Add a page to `docs/` for each feature. Link it from `docs/README.md`.

## Docs to read before you change things

These pages set rules that tests do not check. Read the ones that touch your change before you start. `docs/README.md` lists every page.

- [Critical user flows](docs/critical-flows.md): the flows that must work on an iPhone. Walk the affected flows on a phone-sized screen before you call user-facing work done.
- [Product journeys](docs/journeys.md): each journey step by step, and what works today.
- [Architecture](docs/architecture.md): components, data flows, and the security model.
- [Design](docs/design.md) and [Navigation](docs/navigation.md): the visual rules, tap sizes, and how pages load. Build all UI to these.
- [Voice](docs/voice.md): the rules for all user-facing text.
- [Configuration](docs/configuration.md): the no-values-in-the-repo rule.
- [Supabase](supabase/README.md): the migration workflow, grants, and Edge Functions.
- [Connector threat model](docs/connector-threats.md): untrusted stored text. Read it before you change the connector or any import.
- [Ingredient parsing](docs/ingredient-parsing.md): the parser, the flag rules, and the test sets.
- [Security headers](docs/security.md) and [Testing](docs/testing.md).

## Rules that tests cannot fully guard

Tests catch some of these mistakes. They do not catch all of them. Follow each rule every time.

1. **Blind fixture sets.** Never read or print these sets line by line: `real`, `real2-blind`, `holdout`, `holdout2`, `holdout3`, `holdout4`, and `corrections-blind`. They live in `packages/core/testdata/ingredients/`. Look at counts only.
2. **Parser version.** Raise `PARSER_VERSION` in `packages/core/src/ingredients/version.ts` when parse output or the flag rule can change.
3. **Vendored copies.** `supabase/functions/grocery-sync/core/` and `supabase/functions/mcp/core/` are generated. Do not edit either by hand. `vendor.ts` keeps one file list per function. After you change a file listed in `packages/core/src/groceries/vendor/vendor.ts`, run `pnpm --filter @beryl/core vendor:functions`.
4. **Migrations.** Name each file `<YYYYMMDDHHMMSS>_<snake_case_description>.sql`. Get the timestamp from `date -u +%Y%m%d%H%M%S`. If it does not sort after every migration already on `main`, use the last stamp plus one second. Never edit, rename, or delete a migration that has merged. Add a new one. CI checks this. See `supabase/README.md`. Run `pnpm db:types` after adding a migration.
5. **SQL function grants.** In each new SQL function, revoke execute from `public` and `anon`, then grant execute to the roles that need it, in the same migration. Default privileges in `public` grant the API roles nothing, but Postgres still grants execute to `PUBLIC` on every new function, and a per-schema default cannot remove that.
6. **Keys.** Use `uuid` or `generated ... as identity` keys. A `serial` column needs an explicit `grant usage` on its sequence to the roles that insert, because default privileges in `public` grant the API roles nothing.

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
5. In-app prose speaks lightly in the voice of a warm northern English house cook. Labels, errors, and security text stay plain. Follow `docs/voice.md` for all user-facing text.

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
