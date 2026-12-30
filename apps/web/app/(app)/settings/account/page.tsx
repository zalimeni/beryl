import type { Metadata } from 'next';
import { SignOutButton } from '../../../../components/sign-out-button';
import { Page } from '../../../../components/ui/page';
import { getSessionClaims, requireSignedIn } from '../../../../lib/auth/session';
import { PASSWORD_MIN_LENGTH } from '../../../../lib/auth/validate';
import { ChangePasswordForm } from './change-password-form';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Account · Beryl' };

export default async function AccountPage() {
  // Any signed-in user may change their own password, member or not.
  const viewer = await requireSignedIn();

  // The claims are verified once per request and shared with the layout. The
  // email is only a hint for password managers, so a missing one is fine.
  const claims = await getSessionClaims();
  const email = typeof claims?.email === 'string' ? claims.email : null;

  return (
    <Page back={viewer.kind === 'member' ? { href: '/settings', label: 'Settings' } : undefined}>
      <h2>Change password</h2>
      <p>
        Use at least {PASSWORD_MIN_LENGTH} characters. After this, you can sign in with your email
        and this password. Google and emailed codes still work too.
      </p>
      <ChangePasswordForm email={email} />
      {/* A visitor who is not a member has no More tab, so Sign out is here. */}
      {viewer.kind !== 'member' ? <SignOutButton /> : null}
    </Page>
  );
}
