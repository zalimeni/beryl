import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getClientEnv } from '../env';
import type { Database } from './database.types';

/**
 * Refresh the Supabase session cookie for this request, as the Supabase
 * Next.js guide prescribes for the proxy. Returns the response to send on
 * and whether the request has a valid signed-in user.
 *
 * Server Components cannot write cookies, so this is the one place an
 * expired access token gets refreshed.
 */
export async function updateSession(
  request: NextRequest,
): Promise<{ response: NextResponse; signedIn: boolean }> {
  const env = getClientEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
          // Cache headers that stop a CDN from caching a response that
          // carries someone's session.
          for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
        },
      },
    },
  );

  // Do not run code between createServerClient and getClaims. getClaims
  // validates the JWT signature and refreshes the token when needed. Never
  // trust getSession() in server code: it does not revalidate the token.
  const { data, error } = await supabase.auth.getClaims();
  const signedIn = !error && Boolean(data?.claims?.sub);

  return { response, signedIn };
}

/**
 * Build a redirect that keeps the cookies and cache headers from the
 * session refresh. Dropping them would sign the user out.
 */
export function redirectWithSession(from: NextResponse, url: URL): NextResponse {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  for (const key of ['cache-control', 'expires', 'pragma']) {
    const value = from.headers.get(key);
    if (value !== null) redirect.headers.set(key, value);
  }
  return redirect;
}
