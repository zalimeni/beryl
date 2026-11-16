# Supabase

Database migrations, seed data, and Edge Functions.

## Migrations

Migrations live in `supabase/migrations/`. Name each file
`<YYYYMMDDHHMMSS>_<snake_case_description>.sql`, for example
`20261114155249_core_schema.sql`. The timestamp is in UTC and sets the
order in which files apply.

Rules:

- Get the stamp from `date -u +%Y%m%d%H%M%S`.
- A new migration must sort after every migration on `main`. If the
  stamp from `date` does not, use the last stamp plus one second.
- Never edit, rename, or delete a migration that has merged. The
  Supabase GitHub integration applies it on merge, and production
  refuses a migration whose stamp is earlier than one already applied.
  Add a new migration instead.

CI enforces this on pull requests with `tools/check-migrations`. It
fails when a migration that is on the base branch changed or is gone,
when a new stamp does not sort after the last one on the base branch,
when a name does not match the pattern, or when a stamp is more than 24
hours in the future. To run it locally, use
`pnpm --filter @beryl/check-migrations check origin/main`.

`supabase/seed.sql` holds generic seed data. It applies after all
migrations and must contain nothing specific to any household.
The hosted deploy does not apply it, so data that production needs,
such as the starter ingredient catalog, ships as a migration instead
(see `docs/ingredient-catalog.md`).

## How tests apply migrations

`@beryl/db` (in `packages/db`) runs the SQL in an in-process Postgres
([PGlite](https://pglite.dev)), so tests need no Docker or running
database. Its `createMigratedDb()` helper starts an empty database,
applies every `.sql` file in `supabase/migrations/` in filename order,
and optionally applies `seed.sql`:

```ts
import { createMigratedDb } from '@beryl/db';

const db = await createMigratedDb({ seed: true });
// ... run queries ...
await db.close();
```

Before the migrations, it runs a test-only shim
(`packages/db/src/supabase-shim.ts`). The shim adds what a Supabase
database already has: the `anon`, `authenticated`, and `service_role`
roles, a minimal `auth.users` table, `auth.uid()`, `auth.jwt()`, and the
default grants on `public`. Never copy the shim into a migration.

To test row-level security, run statements as a user with `queryAs` or
`asActor`:

```ts
import { anon, createAuthUser, queryAs, user } from '@beryl/db';

const id = await createAuthUser(db);
await queryAs(db, user(id), 'select * from recipes');
await queryAs(db, anon, 'select * from recipes'); // throws: permission denied
```

Each call returns a fresh, isolated database. Starting one takes a
couple of seconds, so share one per test file and clear the tables
between tests. Files that are not `.sql` (such as `README.md`) are
ignored.
