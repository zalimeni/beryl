'use server';

import { redirect } from 'next/navigation';
import { safeNextPath } from '../../lib/auth/access';
import { parseForm } from '../../lib/auth/validate';
import { createClient } from '../../lib/supabase/server';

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
    // No sign-up from this form. Only invited or owner-created users exist.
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
