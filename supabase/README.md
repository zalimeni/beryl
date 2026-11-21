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

### Grants for `service_role`

The secret key maps to `service_role`, which bypasses row-level
security. It holds no right on any table, view, or sequence in
`public`. The default privileges of `postgres` in `public` leave it
out, so a new object stays closed to it (#152). When an Edge Function
needs data, write a `security definer` function that checks the caller,
revoke `execute` from `public` and `anon`, and grant it to
`service_role`. Never grant `service_role` a table right.
`packages/db/src/rls.test.ts` fails when it can reach a relation or run
a function outside the known list.

### Default privileges for `anon` and `authenticated`

The default privileges of `postgres` in `public` grant `anon` and
`authenticated` nothing on a new table, view, sequence, or function
(#280). A migration must grant what each object needs. Postgres still
grants `execute` on a new function to `PUBLIC`, and a per-schema default
cannot remove that, so revoke `execute` from `public` and `anon` on each
new function in the same migration. The default privileges of
`supabase_admin` in `public` still grant to all three API roles; the
migration role cannot change them, so keep extensions out of `public`.
`packages/db/src/default-privileges.test.ts` checks all of this.

A table made in the Dashboard Table Editor gets no API-role grants.
Grant access in a migration.

`supabase/seed.sql` holds synthetic test data: three test people (one
for each role) and a few made-up recipes. It applies after all
migrations and must contain nothing specific to any household.
Local stacks and the Supabase preview branch of each pull request apply
it. The hosted deploy does not, so data that production needs, such as
the starter ingredient catalog, ships as a migration instead (see
`docs/ingredient-catalog.md`). The test people exist for the browser
tests in `docs/testing.md`.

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
default privileges that `postgres` has in `public` on a new Supabase
project. The migrations then change those defaults, as they do on
production. Never copy the shim into a migration.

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

## Database types

`apps/web/lib/supabase/database.types.ts` is generated from the
migrations. Do not edit it by hand. After you add a migration, run:

```bash
pnpm db:types
```

and commit the result. The command needs no network and no Supabase
CLI: `tools/db-types` applies every migration with `createMigratedDb()`,
reads the `public` schema from the system catalogs, and writes the file
in the shape that `supabase gen types --lang typescript` produces. A test
in `tools/db-types` fails in `pnpm test` while the committed file is
stale.

What it covers:

- `Tables` with `Row`, `Insert`, and `Update`. Columns with a default,
  nullable columns, and identity columns are optional in `Insert`.
  Generated columns and `generated always` identity columns are `never`.
- `Relationships` from foreign keys, and through views that expose the
  key columns, as PostgREST infers them, so embeds such as
  `recipes -> lines_to_fix` type-check.
- `Views`, with every column nullable. Updatable views also get
  `Insert` and `Update`.
- `Functions` with `Args` (arguments with a default are optional) and
  `Returns`. Trigger functions are left out.
- `Enums`, `CompositeTypes`, the `Json` type, the `Tables`,
  `TablesInsert`, `TablesUpdate`, `Enums`, and `CompositeTypes` helpers,
  and `Constants`.

Known differences from `supabase gen types`:

- There is no `__InternalSupabase.PostgrestVersion`. The PostgREST
  version of production cannot be read offline, so the client is typed
  as PostgREST 12 (no `maxAffected`, no spread on to-many embeds).
- Functions get no `SetofOptions`, and tables no `ComputedFields`.
  Nothing in the schema needs them yet.
- The helper types cover `public` only. They have no `{ schema }` form.
- Keys are sorted by code point, not by locale.
- A function with an unnamed argument is left out, unless it has exactly
  one, of type `json`, `jsonb`, `text`, `xml`, or `bytea`.
- Functions that `authenticated` may not execute (the grocery sync
  functions) are included, as `supabase gen types` includes them. A call
  as a signed-in user still fails with a permission error.
- The schema comes from PGlite, which is a newer Postgres than
  production. Catalog details could differ.
