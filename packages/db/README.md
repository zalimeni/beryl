# @beryl/db

Database tests on an in-process Postgres (PGlite). `createMigratedDb()` returns
a fresh database with the test-only Supabase shim and every migration in
`supabase/migrations` applied.

## How the tests start fast

Applying every migration takes seconds, so the Vitest global setup
(`src/global-setup.ts`) does it once per run:

1. It hashes the shim and the migration file names and contents.
2. If `<tmpdir>/beryl-db-test-dump/<hash>.tar` does not exist, it migrates a
   database and saves it with PGlite `dumpDataDir()`. The file is written
   under a temporary name and renamed, so parallel runs never read half a file.
3. It shares the path with the tests through `provide`.

`createMigratedDb()` then loads that dump with `loadDataDir`. A new or edited
migration changes the hash, so a stale dump is never used. Old dumps stay in the
temp directory and are safe to delete.

`createMigratedDb()` applies the migrations itself when there is no dump, or when
the `seed` or `before` option is set.

`schema.test.ts` is its own Vitest project (`from-zero` in `vitest.config.ts`)
with no global setup, so it still applies every migration from zero.
