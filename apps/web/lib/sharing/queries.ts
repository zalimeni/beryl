import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { getClientEnv } from '../env';
import { hashShareToken, MAX_TOKEN_TEXT } from './token';
import { parseSharedRecipe, type SharedRecipe } from './shared-recipe';

/**
 * Look a share token up. Null for every miss: unknown, revoked, malformed, a
 * refused lookup, and a failed call all look the same to the caller.
 *
 * The client is made with the publishable key only and ignores the visitor's
 * cookies, so a signed-in member's session is never sent, and the call runs
 * as `anon`. Its fetch never uses a cache, so a revoked link stops at once.
 */
export async function loadSharedRecipe(
  token: string,
  clientAddress: string,
): Promise<SharedRecipe | null> {
  const env = getClientEnv();
  const supabase = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
    },
  );
  const { data, error } = await supabase.rpc('shared_recipe', {
    // Always the hash of whatever text arrived: the token never reaches the database.
    token_hash: hashShareToken(token.slice(0, MAX_TOKEN_TEXT)),
    client_ip: clientAddress,
  });
  if (error) {
    // The code only: never the token.
    console.error('shared_recipe failed', { code: error.code });
    return null;
  }
  return parseSharedRecipe(data);
}
