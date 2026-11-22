import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { inject } from 'vitest';
import { supabaseShimSql } from './supabase-shim';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Path of the migrated data directory dump, or '' when there is none. */
    migratedDbDumpPath: string;
  }
}

const supabaseDir = fileURLToPath(new URL('../../../supabase', import.meta.url));

export const migrationsDir = join(supabaseDir, 'migrations');
export const seedFile = join(supabaseDir, 'seed.sql');

export interface MigratedDbOptions {
  /** Apply supabase/seed.sql after the migrations. Defaults to false. */
  seed?: boolean;
  /**
   * Apply only the migrations whose file names sort before this one, and
   * skip the seed. For tests of a data move: add old rows, then apply the
   * migration with `applyMigration`.
   */
  before?: string;
}

/**
 * Create an in-memory Postgres (PGlite) with every SQL file in
 * supabase/migrations applied in filename order, then optionally the seed.
 * Each call returns a fresh, isolated database. Close it with `db.close()`.
 *
 * A test-only Supabase shim (see supabase-shim.ts) runs first, because the
 * migrations reference `auth.users`, `auth.uid()`, and the API roles.
 */
export async function createMigratedDb(options: MigratedDbOptions = {}): Promise<PGlite> {
  // Fast path: load the data directory the Vitest global setup dumped once.
  if (!options.seed && options.before === undefined) {
    const dumpPath = migratedDumpPath();
    if (dumpPath !== undefined) {
      try {
        return await createMigratedDbFromDump(dumpPath);
      } catch {
        // A missing or unreadable dump is not an error: apply the migrations.
      }
    }
  }
  return createMigratedDbFromScratch(options);
}

/** The dump path the global setup provided, or undefined outside Vitest. */
function migratedDumpPath(): string | undefined {
  try {
    const path = inject('migratedDbDumpPath');
    return path === '' ? undefined : path;
  } catch {
    return undefined;
  }
}

/**
 * Start PGlite from a data directory dump made by `dumpMigratedDb`. The dump
 * already holds the shim and every migration; no seed.
 */
export async function createMigratedDbFromDump(dumpPath: string): Promise<PGlite> {
  const bytes = await readFile(dumpPath);
  const db = new PGlite({ loadDataDir: new Blob([bytes]) });
  // Wait for the load: cloning or closing a database that is still loading
  // can hang.
  await db.waitReady;
  return db;
}

/** Dump a database's data directory to a file, for `createMigratedDbFromDump`. */
export async function dumpMigratedDb(db: PGlite, dumpPath: string): Promise<void> {
  const dump = await db.dumpDataDir('none');
  await writeFile(dumpPath, Buffer.from(await dump.arrayBuffer()));
}

/**
 * A hash of everything the migrated database is built from: the shim, the
 * migration file names, and their contents. A change to any of them changes
 * the hash, so a dump keyed on it is never stale.
 */
export async function migrationsFingerprint(): Promise<string> {
  const hash = createHash('sha256');
  hash.update(supabaseShimSql);
  for (const file of await migrationFiles()) {
    hash.update(`\0${file}\0`);
    hash.update(await readFile(join(migrationsDir, file)));
  }
  return hash.digest('hex');
}

async function migrationFiles(before?: string): Promise<string[]> {
  return (await readdir(migrationsDir))
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .filter((name) => before === undefined || name < before);
}

/** Apply the shim and the migrations (and the seed, if asked) from zero. */
export async function createMigratedDbFromScratch(
  options: MigratedDbOptions = {},
): Promise<PGlite> {
  const db = new PGlite();
  try {
    await db.exec(supabaseShimSql);
  } catch (error) {
    await db.close();
    throw new Error('apply test-only Supabase shim', { cause: error });
  }

  const { before } = options;
  const files = await migrationFiles(before);

  for (const file of files) {
    try {
      await applyMigration(db, file);
    } catch (error) {
      await db.close();
      throw error;
    }
  }

  if (options.seed && before === undefined) {
    try {
      await db.exec(await readFile(seedFile, 'utf8'));
    } catch (error) {
      await db.close();
      throw new Error('apply seed.sql', { cause: error });
    }
  }

  return db;
}

/** Apply one file from supabase/migrations to the database. */
export async function applyMigration(db: PGlite, file: string): Promise<void> {
  try {
    await db.exec(await readFile(join(migrationsDir, file), 'utf8'));
  } catch (error) {
    throw new Error(`apply migration ${file}`, { cause: error });
  }
}
