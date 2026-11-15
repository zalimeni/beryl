import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { safeNextPath } from '../../../lib/auth/access';
import {
  CALLBACK_PATH,
  exchangeNotice,
  NEXT_COOKIE,
  readCallback,
  signInPath,
} from '../../../lib/auth/oauth';
import { isGoogleSignInEnabled } from '../../../lib/env';
import { createClient } from '../../../lib/supabase/server';

/**
 * Google sign-in returns here, through Supabase, with a one-time `code`.
 * Exchange it for a session, then go to the `next` path saved when the
 * flow started.
 *
 * Every redirect below is a relative path: either the sign-in page or a
 * path from safeNextPath(). No host comes from the request, so this route
 * cannot send anyone to another site.
 */
export async function GET(request: NextRequest): Promise<never> {
  // Google is the only user of this route. Exchange nothing when it is off.
  if (!isGoogleSignInEnabled()) {
    redirect(signInPath('disabled', '/'));
  }

  const cookieStore = await cookies();
  const next = safeNextPath(cookieStore.get(NEXT_COOKIE)?.value);
  cookieStore.delete({ name: NEXT_COOKIE, path: CALLBACK_PATH });

  const step = readCallback(request.nextUrl.searchParams);
  if (step.kind === 'fail') {
    // Log the code only. The description can hold an email address.
    console.error('auth callback: provider returned an error', { code: step.errorCode });
    redirect(signInPath(step.notice, next));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(step.code);
  if (error) {
    console.error('auth callback: code exchange failed', {
      code: error.code,
      status: error.status,
    });
    redirect(signInPath(exchangeNotice(error.code), next));
  }
  redirect(next);
}
