import type { Metadata } from 'next';
import { safeNextPath } from '../../lib/auth/access';
import { signInNoticeText } from '../../lib/auth/messages';
import { GoogleForm } from './google-form';
import { PasswordForm } from './password-form';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Sign in · Beryl' };

/**
 * Three ways to sign in, in this order: Google, email and password, and an
 * emailed one-time code. None of them creates an account. There is no
 * sign-up: the owner creates each account in the Supabase dashboard.
 */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { next: rawNext, error } = await searchParams;
  const next = safeNextPath(Array.isArray(rawNext) ? rawNext[0] : rawNext);
  // A fixed message for a known flag. The flag's value is never shown.
  const notice = signInNoticeText(error);

  return (
    <main className="page">
      <h1>Sign in</h1>
      {notice ? (
        <p className="error" role="alert">
          {notice}
        </p>
      ) : null}
      <GoogleForm next={next} />
      <h2>Or use your email and password</h2>
      <PasswordForm next={next} />
      <details>
        <summary>Email me a code instead</summary>
        <p>We will email you a one-time code. You do not need a password.</p>
        <SignInForm next={next} />
      </details>
    </main>
  );
}
