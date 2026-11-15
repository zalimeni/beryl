import { type NextRequest } from 'next/server';
import { proxyRedirect } from './lib/auth/access';
import { redirectWithSession, updateSession } from './lib/supabase/proxy';

/**
 * Runs before every matched request. It refreshes the session and sends
 * signed-out visitors to the sign-in page. It does not check roles: pages
 * do that, and row-level security enforces them in the database.
 *
 * It does only that. Each request costs one token check, so the matcher
 * below skips everything that needs no session: build assets, images and
 * fonts, and the install files (web app manifest and icons). Those must work
 * for a signed-out visitor too, because a browser fetches them without
 * cookies, and a redirect to sign-in would break installing the app.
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

// Next reads this at build time, so it must stay a plain literal in this file.
export const config = {
  matcher: [
    // Every path except these: built files, images and fonts by extension, and
    // the manifest and icon routes (a bare `icon` or `apple-icon`, or a folder
    // of them).
    '/((?!_next/static|_next/image|favicon\\.ico$|manifest\\.webmanifest$|icon(?:/|$)|apple-icon(?:/|$)|pwa-icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|woff2?)$).*)',
  ],
};
