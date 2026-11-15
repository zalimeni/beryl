import type { Metadata } from 'next';
import { safeNextPath } from '../../lib/auth/access';
import { signInNoticeText } from '../../lib/auth/messages';
import { signInLayout } from '../../lib/auth/methods';
import { isGoogleSignInEnabled } from '../../lib/env';
import { AppBar } from '../../components/app-bar';
import { LogoBadge } from '../../components/ui/logo';
import { Page } from '../../components/ui/page';
import { GoogleForm } from './google-form';
import { PasswordForm } from './password-form';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Sign in · Beryl' };

/**
 * Up to three ways to sign in, in this order: Google, email and password,
 * and an emailed one-time code. Google shows only when the
 * NEXT_PUBLIC_AUTH_GOOGLE_ENABLED flag is on. None of them creates an account. There is no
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
  const layout = signInLayout(isGoogleSignInEnabled());

  return (
    <>
      <AppBar showName />
      <Page title="Sign in" lead={<LogoBadge />}>
        {notice ? (
          <p className="error" role="alert">
            {notice}
          </p>
        ) : null}
        {layout.showGoogle ? <GoogleForm next={next} /> : null}
        <h2>{layout.passwordHeading}</h2>
        <PasswordForm next={next} />
        <details className="disclosure">
          <summary>Email me a code instead</summary>
          <div className="disclosure-body">
            <p>We will email you a one-time code. You do not need a password.</p>
            <SignInForm next={next} />
          </div>
        </details>
      </Page>
    </>
  );
}
