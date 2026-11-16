import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types';
import { createClient } from '../supabase/server';

/**
 * Supabase client for the grocery tables. It acts as the signed-in user, so
 * row-level security applies. It is typed by the generated `Database`
 * types, so each query's row type comes from the schema.
 */
export async function createGroceriesClient(): Promise<SupabaseClient<Database>> {
  return createClient();
}

export type DbError = { code?: string; message: string };

/** A short message for people. Unexpected errors are logged by code only. */
export function describeDbError(error: DbError, action: string): string {
  if (error.code === '42501') return 'You do not have permission to do that.';
  if (error.code === '23514') return 'That text is not allowed. Check it and try again.';
  console.error(`groceries: ${action} failed`, { code: error.code });
  return 'Something went wrong. Try again.';
}
