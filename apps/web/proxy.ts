import { type NextRequest } from 'next/server';
import { proxyRedirect } from './lib/auth/access';
import { redirectWithSession, updateSession } from './lib/supabase/proxy';

/**
 * Runs before every matched request. It refreshes the session and sends
 * signed-out visitors to the sign-in page. It does not check roles: pages
 * do that, and row-level security enforces them in the database.
 */
export async function proxy(request: NextRequest) {
  const { response, signedIn } = await updateSession(request);
  const target = proxyRedirect(request.nextUrl.pathname, request.nextUrl.search, signedIn);
  if (target === null) {
    return response;
  }
  const url = request.nextUrl.clone();
  url.pathname = target.pathname;
  url.search = target.search;
  return redirectWithSession(response, url);
}

export const config = {
  matcher: [
    // Every path except static files and images.
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
