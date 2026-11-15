import { createBrowserClient } from '@supabase/ssr';
import { getClientEnv } from '../env';
import type { Database } from './database.types';

/**
 * Supabase client for Client Components. It uses the publishable key, so
 * row-level security limits what it can reach. `createBrowserClient`
 * returns one shared instance per browser tab.
 */
export function createClient() {
  const env = getClientEnv();
  return createBrowserClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}
