import { mkdir, rename, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { createMigratedDbFromScratch, dumpMigratedDb, migrationsFingerprint } from './migrated-db';

/**
 * Apply the migrations once and dump the data directory, so each test file
 * loads it instead of migrating again (issue #144). The dump file name holds
 * a hash of the shim and the migrations, so a changed migration makes a new
 * dump and a stale one is never read.
 */
export default async function setup(project: TestProject): Promise<void> {
  project.provide('migratedDbDumpPath', '');
  try {
    const dir = join(tmpdir(), 'beryl-db-test-dump');
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${await migrationsFingerprint()}.tar`);
    if (!(await exists(path))) {
      const db = await createMigratedDbFromScratch();
      try {
        // Write to a unique name, then rename: other runs never see half a file.
        const partial = `${path}.${process.pid}.tmp`;
        await dumpMigratedDb(db, partial);
        await rename(partial, path);
      } finally {
        await db.close();
      }
    }
    project.provide('migratedDbDumpPath', path);
  } catch (error) {
    // Tests fall back to applying the migrations themselves.
    console.warn('db test dump unavailable; applying migrations per test', error);
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
