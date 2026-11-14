import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { getServerEnv, requireSecretKey } from '../env/server';
import type { Database } from './database.types';

/**
 * Supabase client with the secret key. It BYPASSES row-level security.
 *
 * Use it only for what the publishable key cannot do, such as sending an
 * invite. Check that the caller is an admin before every use, because the
 * database cannot check for you here. Never pass this client, or anything it
 * returns unfiltered, to a Client Component.
 *
 * `server-only` makes the build fail if a client module imports this file,
 * so the secret key cannot reach the browser bundle.
 */
export function createAdminClient() {
  const env = getServerEnv();
  const secretKey = requireSecretKey(env);

  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, secretKey, {
    auth: {
      // No user session: this client acts only as the service role.
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
