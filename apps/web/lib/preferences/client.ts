import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types';
import { createClient } from '../supabase/server';

/**
 * A Supabase client for the settings and preferences tables. It acts as the
 * signed-in user, so row-level security applies. It is typed by the
 * generated `Database` types, so each query's row type comes from the schema.
 */
export async function createPreferencesClient(): Promise<SupabaseClient<Database>> {
  return createClient();
}
