// Pure access decisions. No framework or network code, so it is unit tested.
//
// These checks only choose what the app shows and where it sends people.
// They are a convenience. Row-level security in the database is what
// enforces access: a request the UI lets through still fails if the
// policies forbid it.

import type { Database } from '../supabase/database.types';

export type MemberRole = Database['public']['Enums']['member_role'];

/** Every role, in order of decreasing access. Must match the database enum. */
export const MEMBER_ROLES = ['admin', 'editor'] as const satisfies readonly MemberRole[];

// Fails to compile if the database enum gains a role this list lacks.
type UnlistedRole = Exclude<MemberRole, (typeof MEMBER_ROLES)[number]>;
export const ALL_ROLES_LISTED: [UnlistedRole] extends [never] ? true : false = true;

export const ROLE_LABELS: Readonly<Record<MemberRole, string>> = {
  admin: 'Admin',
  editor: 'Editor',
};

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === 'string' && (MEMBER_ROLES as readonly string[]).includes(value);
}

export const SIGN_IN_PATH = '/sign-in';
export const NO_ACCESS_PATH = '/no-access';
export const HOME_PATH = '/';

/**
 * The page a member lands on from the home address. It is the recipe list,
 * which never sends a member back to home, so there is no loop.
 */
export const LANDING_PATH = '/recipes';

/** Who is asking, as far as the server knows. */
export type Viewer =
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'non-member'; readonly userId: string }
  | {
      readonly kind: 'member';
      readonly userId: string;
      readonly role: MemberRole;
      readonly displayName: string | null;
    };

export type AccessDecision =
  { readonly kind: 'allow' } | { readonly kind: 'redirect'; readonly to: string };

/**
 * Decide whether a viewer may see a page that needs one of `allowed`.
 * Signed-out viewers go to sign-in, non-members to the no-access page, and
 * members with the wrong role to the home page, which every role may see.
 */
export function decideAccess(viewer: Viewer, allowed: readonly MemberRole[]): AccessDecision {
  switch (viewer.kind) {
    case 'signed-out':
      return { kind: 'redirect', to: SIGN_IN_PATH };
    case 'non-member':
      return { kind: 'redirect', to: NO_ACCESS_PATH };
    case 'member':
      return allowed.includes(viewer.role)
        ? { kind: 'allow' }
        : { kind: 'redirect', to: HOME_PATH };
  }
}

// /auth/callback must be public: Google sign-in returns there before the
// person has a session.
export const PUBLIC_PATHS = [SIGN_IN_PATH, '/auth/confirm', '/auth/callback'] as const;

/**
 * The share page (#282) is the only public route with a variable part. Its
 * pattern matches exactly `/s/<one segment>`: not `/s`, not `/s/`, not
 * `/s/<token>/more`. Every other path stays behind sign-in. A test lists the
 * public paths and fails when one is added.
 */
export const PUBLIC_PATH_PATTERNS: readonly RegExp[] = [/^\/s\/[^/]+$/];

/** True for pages a signed-out visitor may open. */
export function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`)) ||
    PUBLIC_PATH_PATTERNS.some((pattern) => pattern.test(pathname))
  );
}

/**
 * Decide where the proxy sends a request, or null to let it through.
 * Signed-out visitors go to sign-in and come back afterwards. Signed-in
 * visitors skip the sign-in page.
 */
export function proxyRedirect(
  pathname: string,
  search: string,
  signedIn: boolean,
): { pathname: string; search: string } | null {
  if (!signedIn && !isPublicPath(pathname)) {
    const back = `${pathname}${search}`;
    const query = back === HOME_PATH ? '' : `?${new URLSearchParams({ next: back })}`;
    return { pathname: SIGN_IN_PATH, search: query };
  }
  if (signedIn && pathname === SIGN_IN_PATH) {
    return { pathname: HOME_PATH, search: '' };
  }
  return null;
}

/**
 * Turn an untrusted `next` value into a same-site path. Anything that could
 * leave the site, such as `//evil.example` or `https://...`, becomes `/`.
 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) {
    return HOME_PATH;
  }
  // Browsers treat a backslash like a slash, and strip tabs and newlines.
  if (raw.includes('\\') || hasControlCharacter(raw)) {
    return HOME_PATH;
  }
  const base = 'http://beryl.invalid';
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return HOME_PATH;
  }
  if (url.origin !== base) {
    return HOME_PATH;
  }
  const result = `${url.pathname}${url.search}${url.hash}`;
  // Normalising can collapse `/.//evil.example` into `//evil.example`, which
  // a browser reads as another site. Check the result, not just the input.
  if (result.startsWith('//') || result.startsWith('/\\')) {
    return HOME_PATH;
  }
  return result;
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
