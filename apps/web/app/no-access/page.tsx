import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppBar } from '../../components/app-bar';
import { SignOutButton } from '../../components/sign-out-button';
import { CookPicture } from '../../components/ui/logo';
import { Page } from '../../components/ui/page';
import { requireSignedIn } from '../../lib/auth/session';
import { createClient } from '../../lib/supabase/server';
import { ClaimAdminForm } from './claim-admin-form';
import { VOICE } from '../../lib/voice/phrases';

export const metadata: Metadata = { title: 'No access · Beryl' };

export default async function NoAccessPage() {
  const viewer = await requireSignedIn();
  if (viewer.kind === 'member') {
    redirect('/');
  }

  // Ask the database whether a claim could succeed now. The claim itself
  // checks again, so a race here cannot grant anything.
  const supabase = await createClient();
  const { data: canClaim, error } = await supabase.rpc('can_claim_first_admin');
  if (error) {
    console.error('can_claim_first_admin failed', { code: error.code });
  }

  return (
    <>
      <AppBar showName />
      <Page
        title="No access yet"
        lead={<CookPicture pose={canClaim === true ? 'welcome' : 'worried'} />}
      >
        <p>{VOICE.noAccess}</p>
        {canClaim === true ? (
          <ClaimAdminForm />
        ) : (
          <p>Ask an admin to add you, then reload this page.</p>
        )}
        {/* These used to sit in the header. The app bar holds the name only. */}
        <div className="form-actions">
          <Link href="/settings/account" className="link-block">
            Account
          </Link>
          <SignOutButton />
        </div>
      </Page>
    </>
  );
}
