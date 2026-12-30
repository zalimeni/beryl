import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types';
import { createClient } from '../supabase/server';

/**
 * Supabase client for the recipe tables. It acts as the signed-in user, so
 * row-level security applies. It is typed by the generated `Database`
 * types, so each query's row type comes from the schema.
 */
export async function createRecipesClient(): Promise<SupabaseClient<Database>> {
  return createClient();
}

/** The Postgres error codes the recipe code reacts to. */
export const PG_INSUFFICIENT_PRIVILEGE = '42501';
export const PG_NO_DATA_FOUND = 'P0002';
export const PG_CHECK_VIOLATION = '23514';

export type DbError = { code?: string; message: string };

/**
 * Turn a database error into a short message for people. Anything we do not
 * expect is logged by code only, never with row data.
 */
export function describeDbError(error: DbError, action: string): string {
  if (error.code === PG_INSUFFICIENT_PRIVILEGE) {
    return 'You do not have permission to do that.';
  }
  if (error.code === PG_NO_DATA_FOUND) {
    return 'That recipe was not found. It may have been deleted.';
  }
  console.error(`${action} failed`, { code: error.code });
  return 'Something went wrong. Try again.';
}
