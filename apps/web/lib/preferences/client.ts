import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '../supabase/server';
import type { PreferencesDatabase } from '../supabase/types/preferences';

/**
 * A Supabase client typed for the settings and preferences tables. It acts as
 * the signed-in user, so row-level security applies.
 *
 * The cast exists only because database.types.ts is generated after the
 * migration is applied and does not list these tables yet. Remove it then.
 */
export async function createPreferencesClient(): Promise<SupabaseClient<PreferencesDatabase>> {
  const supabase = await createClient();
  return supabase as unknown as SupabaseClient<PreferencesDatabase>;
}
