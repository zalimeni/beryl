import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { supabaseShimSql } from './supabase-shim';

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
  const db = new PGlite();
  try {
    await db.exec(supabaseShimSql);
  } catch (error) {
    await db.close();
    throw new Error('apply test-only Supabase shim', { cause: error });
  }

  const { before } = options;
  const files = (await readdir(migrationsDir))
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .filter((name) => before === undefined || name < before);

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
