'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { safeNextPath } from '../../lib/auth/access';
import { describePasswordSignInError } from '../../lib/auth/messages';
import { NEXT_COOKIE, nextCookieOptions, oauthCallbackUrl, signInPath } from '../../lib/auth/oauth';
import { parseForm } from '../../lib/auth/validate';
import { failure, type FormState } from '../../lib/forms';
import { isGoogleSignInEnabled } from '../../lib/env';
import { createClient } from '../../lib/supabase/server';

// ---------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------

/**
 * Start Google sign-in. Asks Supabase for the Google URL and sends the
 * browser there. Google returns through Supabase to /auth/callback.
 *
 * Supabase stores the PKCE code verifier in a cookie on this response, and
 * we store the safe `next` path beside it. The browser must finish the
 * flow in this same browser, which suits phones.
 */
export async function signInWithGoogle(formData: FormData): Promise<void> {
  const next = safeNextPath(formData.get('next'));
  // Refuse when the flag is off, whatever the page showed.
  if (!isGoogleSignInEnabled()) {
    console.error('sign-in: google refused, it is turned off');
    redirect(signInPath('disabled', next));
  }
  const requestHeaders = await headers();
  const redirectTo = oauthCallbackUrl(
    requestHeaders.get('origin'),
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'),
  );
  if (redirectTo === null) {
    console.error('sign-in: google refused, origin does not match host');
    redirect(signInPath('google', next));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error || !data.url) {
    console.error('sign-in: google start failed', { code: error?.code, status: error?.status });
    redirect(signInPath('google', next));
  }

  const cookieStore = await cookies();
  cookieStore.set(NEXT_COOKIE, next, nextCookieOptions(redirectTo.startsWith('https:')));
  redirect(data.url);
}

// ---------------------------------------------------------------------
// Email and password
// ---------------------------------------------------------------------

/** Sign in with email and password. Never creates an account. */
export async function signInWithPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm('signInPassword', formData);
  if (!parsed.ok) {
    return failure('Enter your email and password.');
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const described = describePasswordSignInError(error.code);
    if (!described.expected) {
      console.error('sign-in: password failed', { code: error.code, status: error.status });
    }
    return failure(described.message);
  }
  redirect(safeNextPath(formData.get('next')));
}

// ---------------------------------------------------------------------
// Emailed one-time code
// ---------------------------------------------------------------------

export type SignInState =
  | { readonly step: 'email'; readonly error?: string }
  | { readonly step: 'code'; readonly email: string; readonly error?: string };

// Supabase returns these when the email has no account. Treat them like
// success so the form does not reveal who has an account.
const NO_ACCOUNT_CODES = new Set(['otp_disabled', 'signup_disabled', 'user_not_found']);
const RATE_LIMIT_CODES = new Set(['over_email_send_rate_limit', 'over_request_rate_limit']);

/**
 * The sign-in form's single action. The submit button's `intent` picks the
 * step: send a code, verify a code, or start over with another email.
 */
export async function signIn(prev: SignInState, formData: FormData): Promise<SignInState> {
  switch (formData.get('intent')) {
    case 'send':
      return sendCode(formData);
    case 'verify':
      return verifyCode(prev, formData);
    default:
      return { step: 'email' };
  }
}

/** Step 1: email a one-time code. Never creates an account. */
async function sendCode(formData: FormData): Promise<SignInState> {
  const parsed = parseForm('sendCode', formData);
  if (!parsed.ok) {
    return { step: 'email', error: 'Enter a valid email address.' };
  }
  const { email } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    // No sign-up from this form. Only owner-created users exist.
    options: { shouldCreateUser: false },
  });

  if (error && error.code !== undefined && RATE_LIMIT_CODES.has(error.code)) {
    return { step: 'email', error: 'Too many requests. Wait a minute, then try again.' };
  }
  if (error && !(error.code !== undefined && NO_ACCOUNT_CODES.has(error.code))) {
    console.error('sign-in: send code failed', { code: error.code, status: error.status });
    return { step: 'email', error: 'Could not send a code. Try again.' };
  }
  return { step: 'code', email };
}

/** Step 2: check the code and start a session. */
async function verifyCode(prev: SignInState, formData: FormData): Promise<SignInState> {
  const parsed = parseForm('verifyCode', formData);
  const email = prev.step === 'code' ? prev.email : '';
  if (!parsed.ok) {
    return parsed.fields.includes('email')
      ? { step: 'email', error: 'Enter your email address again.' }
      : { step: 'code', email, error: 'Enter the code from the email. It is only digits.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    email: parsed.data.email,
    token: parsed.data.code,
    type: 'email',
  });
  if (error) {
    return {
      step: 'code',
      email: parsed.data.email,
      error: 'That code did not work. Check it, or ask for a new one.',
    };
  }
  redirect(safeNextPath(formData.get('next')));
}
