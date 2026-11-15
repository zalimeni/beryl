// Pure helpers for Google sign-in (OAuth with PKCE). No framework or network
// code, so it is unit tested.
//
// The flow:
// 1. The sign-in page posts to a server action. The action asks Supabase
//    for the Google URL, with `redirectTo` set to this app's /auth/callback.
//    It stores the safe `next` path in a short-lived cookie, then sends the
//    browser to Google.
// 2. Google returns to Supabase, which redirects to /auth/callback with a
//    one-time `code`, or with an error.
// 3. The callback exchanges the code for a session and redirects to the
//    `next` path from the cookie.
//
// Open redirects: the callback only ever redirects to a relative path that
// safeNextPath() returned. `redirectTo` is built from the request's own
// origin, and Supabase checks it against the Redirect URLs allow list.

import { SIGN_IN_PATH } from './access';
import { isSignInNotice, type SignInNotice } from './messages';

export const CALLBACK_PATH = '/auth/callback';

/** Cookie that carries the `next` path through the Google round trip. */
export const NEXT_COOKIE = 'beryl-oauth-next';

/** Ten minutes: enough to finish Google sign-in, short enough to expire. */
export const NEXT_COOKIE_MAX_AGE = 600;

export function nextCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    // Lax: the browser still sends it on the top-level redirect back from
    // Supabase, which is a cross-site GET navigation.
    sameSite: 'lax' as const,
    secure,
    path: CALLBACK_PATH,
    maxAge: NEXT_COOKIE_MAX_AGE,
  };
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Build the OAuth `redirectTo` URL from the request's `Origin` header and
 * the host the request was sent to. Returns null unless the origin is a
 * bare origin for that same host, over https (or http on a loopback host
 * for local development).
 *
 * This never trusts a host the browser did not itself connect to: the
 * origin must match the request host. Supabase then checks the URL against
 * its Redirect URLs allow list, and falls back to the Site URL otherwise.
 */
export function oauthCallbackUrl(
  origin: string | null | undefined,
  requestHost: string | null | undefined,
): string | null {
  if (!origin || !requestHost) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  // A bare origin has no path, query, or credentials, and is already in
  // canonical form. Anything else is refused rather than repaired.
  if (url.origin !== origin) {
    return null;
  }
  const host = requestHost.split(',')[0]!.trim().toLowerCase();
  if (url.host !== host) {
    return null;
  }
  const secure = url.protocol === 'https:';
  const localDev = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
  if (!secure && !localDev) {
    return null;
  }
  return `${url.origin}${CALLBACK_PATH}`;
}

/** What the callback should do with the query string Supabase sent. */
export type CallbackStep =
  | { readonly kind: 'exchange'; readonly code: string }
  | { readonly kind: 'fail'; readonly notice: SignInNotice; readonly errorCode: string | null };

// Supabase returns this when the Google account has no Beryl account and
// public sign-up is off.
const NO_ACCOUNT_CODES = new Set(['signup_disabled']);

/** Decide the callback's next step from the query Supabase redirected with. */
export function readCallback(params: URLSearchParams): CallbackStep {
  const errorCode = params.get('error_code');
  if (errorCode !== null && NO_ACCOUNT_CODES.has(errorCode)) {
    return { kind: 'fail', notice: 'no-account', errorCode };
  }
  if (params.has('error') || errorCode !== null) {
    return { kind: 'fail', notice: 'google', errorCode: errorCode ?? params.get('error') };
  }
  const code = params.get('code');
  if (!code || code.length > 1024) {
    return { kind: 'fail', notice: 'google', errorCode: null };
  }
  return { kind: 'exchange', code };
}

/** Pick the notice for a failed code exchange. */
export function exchangeNotice(errorCode: string | undefined): SignInNotice {
  return errorCode !== undefined && NO_ACCOUNT_CODES.has(errorCode) ? 'no-account' : 'google';
}

/**
 * The sign-in page with a notice, keeping a safe `next` path. `next` must
 * already come from safeNextPath().
 */
export function signInPath(notice: SignInNotice, next: string): string {
  if (!isSignInNotice(notice)) {
    return SIGN_IN_PATH;
  }
  const params = new URLSearchParams({ error: notice });
  if (next !== '/') {
    params.set('next', next);
  }
  return `${SIGN_IN_PATH}?${params}`;
}
