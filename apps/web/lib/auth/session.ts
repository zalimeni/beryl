import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createClient } from '../supabase/server';
import { decideAccess, isMemberRole, MEMBER_ROLES, type MemberRole, type Viewer } from './access';

// Role checks for Server Components and Server Actions.
//
// IMPORTANT: these checks are a convenience. They decide what to render and
// where to redirect. Row-level security in the database enforces access on
// every query, whatever the UI does. The app uses only the publishable key,
// so every query runs as the signed-in user.

/**
 * The verified claims of this request's session token, or null when there is
 * no valid session. Cached for the length of one request, so the app layout,
 * the page, and any helper that needs a claim share one check.
 */
export const getSessionClaims = cache(async (): Promise<Record<string, unknown> | null> => {
  const supabase = await createClient();
  // getClaims validates the JWT signature. Never use getSession() here.
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims;
});

/**
 * Load the viewer for this request: signed out, signed in without a member
 * row, or a member with a role. Cached for the length of one request. This
 * is the one auth and role lookup per request: the app layout and the page
 * both call it and share the result, at the cost of one token check and one
 * query. Call it, or `requireRole`, and do not ask Supabase again.
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  const claims = await getSessionClaims();
  const userId = claims?.sub;
  if (typeof userId !== 'string' || userId === '') {
    return { kind: 'signed-out' };
  }

  const supabase = await createClient();
  // RLS lets a user read their own members row and no one else's.
  const { data: row, error: rowError } = await supabase
    .from('members')
    .select('role, display_name')
    .eq('user_id', userId)
    .maybeSingle();
  if (rowError) {
    throw new Error('load member row', { cause: rowError });
  }
  if (!row || !isMemberRole(row.role)) {
    return { kind: 'non-member', userId };
  }
  return { kind: 'member', userId, role: row.role, displayName: row.display_name };
});

export type Member = Extract<Viewer, { kind: 'member' }>;

/**
 * Require a member with one of `allowed`. Redirects otherwise: signed-out
 * viewers to sign-in, non-members to the no-access page, and other roles to
 * the home page.
 */
export async function requireRole(allowed: readonly MemberRole[]): Promise<Member> {
  const viewer = await getViewer();
  const decision = decideAccess(viewer, allowed);
  if (decision.kind === 'redirect' || viewer.kind !== 'member') {
    redirect(decision.kind === 'redirect' ? decision.to : '/');
  }
  return viewer;
}

/** Require any member, whatever the role. */
export function requireMember(): Promise<Member> {
  return requireRole(MEMBER_ROLES);
}

/** Require a signed-in user, member or not. Returns the viewer. */
export async function requireSignedIn(): Promise<Exclude<Viewer, { kind: 'signed-out' }>> {
  const viewer = await getViewer();
  if (viewer.kind === 'signed-out') {
    redirect('/sign-in');
  }
  return viewer;
}
