import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getClientEnv } from '../env';
import type { Database } from './database.types';

/**
 * Supabase client for Server Components, Server Actions, and Route Handlers.
 * It acts as the signed-in user, so row-level security applies. Create a new
 * one for each request; never store it in a module variable.
 */
export async function createClient() {
  // Read cookies first. That marks the route as dynamic, so the build does
  // not prerender it and never needs the environment values.
  const cookieStore = await cookies();
  const env = getClientEnv();

  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Server Components cannot set cookies. The proxy refreshes the
            // session on every request, so a failed write here is safe to
            // ignore. Server Actions and Route Handlers can set cookies.
          }
        },
      },
    },
  );
}
