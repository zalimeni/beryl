import { fileURLToPath } from 'node:url';
import { createMigratedDb } from '@beryl/db';
import { format, resolveConfig } from 'prettier';
import { introspect } from './introspect';
import { render } from './render';

/** The generated file, which the web app imports. */
export const outputFile = fileURLToPath(
  new URL('../../../apps/web/lib/supabase/database.types.ts', import.meta.url),
);

/** Formats source with the repository's Prettier settings for the output file. */
export async function formatTypes(source: string): Promise<string> {
  const config = await resolveConfig(outputFile);
  return format(source, { ...config, filepath: outputFile });
}

/**
 * Applies every migration to a fresh in-process Postgres and returns the
 * formatted contents of database.types.ts. Needs no network.
 */
export async function generateTypes(): Promise<string> {
  const db = await createMigratedDb();
  try {
    return await formatTypes(render(await introspect(db)));
  } finally {
    await db.close();
  }
}
