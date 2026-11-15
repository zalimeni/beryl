import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { requireSignedIn } from '../../../../lib/auth/session';
import { PASSWORD_MIN_LENGTH } from '../../../../lib/auth/validate';
import { createClient } from '../../../../lib/supabase/server';
import { ChangePasswordForm } from './change-password-form';

export const metadata: Metadata = { title: 'Account · Beryl' };

export default async function AccountPage() {
  // Any signed-in user may change their own password, member or not.
  const viewer = await requireSignedIn();

  const supabase = await createClient();
  // getClaims validates the JWT. The email is only a hint for password
  // managers, so a missing one is fine.
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === 'string' ? data.claims.email : null;

  return (
    <Page
      title="Account"
      back={viewer.kind === 'member' ? { href: '/settings', label: 'Settings' } : undefined}
    >
      <h2>Change password</h2>
      <p>
        Use at least {PASSWORD_MIN_LENGTH} characters. After this, you can sign in with your email
        and this password. Google and emailed codes still work too.
      </p>
      <ChangePasswordForm email={email} />
    </Page>
  );
}
