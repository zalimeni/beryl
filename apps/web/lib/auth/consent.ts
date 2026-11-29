// Pure helpers for the OAuth consent page at /oauth/consent. No framework or
// network code, so it is unit tested.
//
// Supabase Auth is the OAuth 2.1 server. When an app such as the Claude
// connector asks to sign in, Supabase checks the request (client, redirect
// URI, PKCE), then sends the browser here with `?authorization_id=<id>`.
// This page shows the request and posts the person's choice back to
// Supabase. Supabase answers with the URL to send the browser to: the
// client's callback with a code, or with `error=access_denied`.
//
// We never build a redirect from the query string. The only external
// redirect goes to a `redirect_url` that Supabase returned, and only when it
// passes `allowedRedirect` and matches the redirect URI Supabase showed us.

import { MEMBER_ROLES, SIGN_IN_PATH, type MemberRole, type Viewer } from './access';

export const CONSENT_PATH = '/oauth/consent';

/**
 * Roles that may approve a connector. Issue #46 asks for any signed-in
 * member. The connector acts as that person, so row-level security limits
 * it to what their role may do.
 */
export const CONSENT_ROLES: readonly MemberRole[] = MEMBER_ROLES;

// Supabase puts the id in a URL path (`/oauth/authorizations/<id>`), so only
// URL-safe characters are allowed. This stops `../` or `?` tricks.
const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{8,128}$/;

/** The authorization id, or null unless it is one well-formed string. */
export function parseAuthorizationId(raw: unknown): string | null {
  return typeof raw === 'string' && AUTHORIZATION_ID.test(raw) ? raw : null;
}

/** Read the page's query. A repeated or malformed id is refused. */
export function readConsentQuery(
  params: Readonly<Record<string, string | string[] | undefined>>,
): string | null {
  return parseAuthorizationId(params.authorization_id);
}

/** The consent page for one request, to come back to after sign-in. */
export function consentPath(authorizationId: string): string {
  return `${CONSENT_PATH}?${new URLSearchParams({ authorization_id: authorizationId })}`;
}

/** The sign-in page, returning to this consent request afterwards. */
export function consentSignInPath(authorizationId: string): string {
  return `${SIGN_IN_PATH}?${new URLSearchParams({ next: consentPath(authorizationId) })}`;
}

export type ConsentAccess =
  | { readonly kind: 'sign-in' }
  | { readonly kind: 'refuse' }
  | { readonly kind: 'allow'; readonly userId: string };

/** Decide whether this viewer may answer a consent request. */
export function decideConsentAccess(viewer: Viewer): ConsentAccess {
  switch (viewer.kind) {
    case 'signed-out':
      return { kind: 'sign-in' };
    case 'non-member':
      return { kind: 'refuse' };
    case 'member':
      return CONSENT_ROLES.includes(viewer.role)
        ? { kind: 'allow', userId: viewer.userId }
        : { kind: 'refuse' };
  }
}

/**
 * Where an approved app may send the browser back to. Claude's web, desktop
 * and mobile apps use `https://claude.ai/api/mcp/auth_callback`. Claude Code
 * uses a loopback address on any port. Anything else is refused, even if
 * Supabase accepted it, because dynamic client registration lets anyone
 * register a client with any redirect URI.
 */
export const ALLOWED_HTTPS_HOSTS: readonly string[] = ['claude.ai'];
export const ALLOWED_LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1'];

/**
 * The same list as CSP `form-action` sources, so a no-JavaScript form post
 * may follow the redirect once the policy is enforced.
 */
export const CONSENT_FORM_ACTION_SOURCES: readonly string[] = [
  ...ALLOWED_HTTPS_HOSTS.map((host) => `https://${host}`),
  ...ALLOWED_LOOPBACK_HOSTS.map((host) => `http://${host}:*`),
];

/** The parsed URL when it may be a consent redirect target, else null. */
export function allowedRedirect(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username !== '' || url.password !== '') return null;
  if (url.protocol === 'https:') {
    return ALLOWED_HTTPS_HOSTS.includes(url.hostname) && url.port === '' ? url : null;
  }
  if (url.protocol === 'http:') {
    return ALLOWED_LOOPBACK_HOSTS.includes(url.hostname) ? url : null;
  }
  return null;
}

/**
 * The URL to redirect to after a decision, or null. It must be allowed and
 * must go to the same origin and path as the redirect URI Supabase showed on
 * the consent page. Only its query (code or error, and state) may differ.
 */
export function decisionRedirect(redirectUrl: unknown, registeredUri: string): string | null {
  const target = allowedRedirect(redirectUrl);
  const registered = allowedRedirect(registeredUri);
  if (target === null || registered === null) return null;
  if (target.origin !== registered.origin || target.pathname !== registered.pathname) {
    return null;
  }
  return target.href;
}

/** The host to show on the consent page, or null when it is not allowed. */
export function redirectHost(registeredUri: string): string | null {
  return allowedRedirect(registeredUri)?.host ?? null;
}

const SCOPE_LABELS: Readonly<Record<string, string>> = {
  openid: 'Confirm who you are',
  email: 'See your email address',
  profile: 'See your basic profile',
  phone: 'See your phone number',
  offline_access: 'Stay connected when you are not using it',
};

const SCOPE_TOKEN = /^[\x21\x23-\x5b\x5d-\x7e]{1,64}$/;
const MAX_SCOPES = 20;

export type ScopeLine = { readonly scope: string; readonly label: string };

/**
 * Turn Supabase's space-separated `scope` into lines to show. Each scope is
 * shown once. Unknown scopes are shown by name. Malformed ones are dropped.
 * Supabase uses `email` when a client asks for nothing.
 */
export function describeScopes(scope: unknown): ScopeLine[] {
  if (typeof scope !== 'string') return [];
  const seen = new Set<string>();
  const lines: ScopeLine[] = [];
  for (const item of scope.split(/\s+/)) {
    if (!SCOPE_TOKEN.test(item) || seen.has(item)) continue;
    seen.add(item);
    lines.push({ scope: item, label: SCOPE_LABELS[item] ?? `Access named "${item}"` });
    if (lines.length === MAX_SCOPES) break;
  }
  return lines;
}

const MAX_CLIENT_NAME = 80;

/**
 * The client's name as the app registered it. Supabase does not check it,
 * so the page says so. Control characters are removed and long names cut.
 */
export function clientDisplayName(name: unknown): string {
  if (typeof name !== 'string') return 'An unnamed app';
  let clean = '';
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    clean += code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? ' ' : char;
  }
  clean = clean.replace(/\s+/g, ' ').trim();
  if (clean === '') return 'An unnamed app';
  const chars = [...clean];
  return chars.length > MAX_CLIENT_NAME ? `${chars.slice(0, MAX_CLIENT_NAME).join('')}…` : clean;
}

const MAX_CLIENT_ID = 128;

/**
 * The client id as Supabase returned it, to show as text. Supabase makes
 * the id, so it is normally a UUID. Control characters are removed and a
 * long value is cut, so an odd value cannot fill the page.
 */
export function clientDisplayId(id: unknown): string {
  if (typeof id !== 'string') return 'Unknown';
  const clean = [...id].filter((char) => !/[\p{C}\p{Z}]/u.test(char)).join('');
  if (clean === '') return 'Unknown';
  const chars = [...clean];
  return chars.length > MAX_CLIENT_ID ? `${chars.slice(0, MAX_CLIENT_ID).join('')}…` : clean;
}

export type ConsentRow = { readonly label: string; readonly value: string };

/**
 * The lines that say which app asks: name, client id, and the host it sends
 * the browser back to. The name is chosen by whoever registered the client,
 * so the id and host sit beside it. Plain security text, shown as text.
 */
export function clientRows(
  client: { readonly id?: unknown; readonly name?: unknown },
  host: string,
): ConsentRow[] {
  return [
    { label: 'App name', value: clientDisplayName(client.name) },
    { label: 'App ID', value: clientDisplayId(client.id) },
    { label: 'Sends you back to', value: host },
  ];
}

/** A consent choice from the form. */
export type ConsentDecision = 'approve' | 'deny';

export function parseDecision(raw: unknown): ConsentDecision | null {
  return raw === 'approve' || raw === 'deny' ? raw : null;
}
