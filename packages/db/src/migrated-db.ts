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
   * Extra SQL to run after the shim and before the migrations. Tests use it
   * to reproduce a platform setting the shim leaves out.
   */
  preludeSql?: string;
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
    if (options.preludeSql) await db.exec(options.preludeSql);
  } catch (error) {
    await db.close();
    throw new Error('apply test-only Supabase shim or prelude', { cause: error });
  }

  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();

  for (const file of files) {
    try {
      await db.exec(await readFile(join(migrationsDir, file), 'utf8'));
    } catch (error) {
      await db.close();
      throw new Error(`apply migration ${file}`, { cause: error });
    }
  }

  if (options.seed) {
    try {
      await db.exec(await readFile(seedFile, 'utf8'));
    } catch (error) {
      await db.close();
      throw new Error('apply seed.sql', { cause: error });
    }
  }

  return db;
}
