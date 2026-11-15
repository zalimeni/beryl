import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SiteHeader } from '../../components/site-header';
import { Page } from '../../components/ui/page';
import { requireSignedIn } from '../../lib/auth/session';
import { createClient } from '../../lib/supabase/server';
import { ClaimAdminForm } from './claim-admin-form';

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
      <SiteHeader />
      <Page title="No access yet">
        <p>You are signed in, but you are not a member of this household.</p>
        {canClaim === true ? (
          <ClaimAdminForm />
        ) : (
          <p>Ask an admin to add you, then reload this page.</p>
        )}
      </Page>
    </>
  );
}
