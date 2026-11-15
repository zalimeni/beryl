import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '../supabase/server';

/**
 * Supabase client for the recipe tables. It acts as the signed-in user, so
 * row-level security applies.
 *
 * The hand-written `Database` type does not cover the recipe tables yet, so
 * this returns an untyped client. Every query in lib/recipes gives its result
 * type explicitly with `overrideTypes`, using the row types in
 * lib/supabase/types/recipes.ts. When generated types arrive, return the
 * typed client here and drop the overrides.
 */
export async function createRecipesClient(): Promise<SupabaseClient> {
  return (await createClient()) as unknown as SupabaseClient;
}

/** The Postgres error codes the recipe code reacts to. */
export const PG_INSUFFICIENT_PRIVILEGE = '42501';
export const PG_NO_DATA_FOUND = 'P0002';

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
