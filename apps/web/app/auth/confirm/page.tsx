import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNextPath } from '../../../lib/auth/access';
import { AppBar } from '../../../components/app-bar';
import { LogoBadge } from '../../../components/ui/logo';
import { Page } from '../../../components/ui/page';
import { ConfirmForm } from './confirm-form';
import { VOICE } from '../../../lib/voice/phrases';

// The URL holds a one-time token. Do not send it to any other site.
export const metadata: Metadata = { title: 'Confirm · Beryl', referrer: 'no-referrer' };

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

/**
 * Landing page for sign-in links in Supabase emails.
 * The link carries a one-time token hash. This page does not use it on
 * load: the person must press Continue. Email security scanners open links
 * automatically, and a GET that spent the token would break the link before
 * the person clicks it.
 */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const tokenHash = first(params.token_hash);
  const type = first(params.type);

  return (
    <>
      <AppBar showName />
      <Page title="Welcome to Beryl" lead={<LogoBadge />}>
        {tokenHash && type ? (
          <>
            <p>{VOICE.nearlyThere} Press Continue to finish signing in on this device.</p>
            <ConfirmForm
              tokenHash={tokenHash}
              type={type}
              next={safeNextPath(first(params.next))}
            />
          </>
        ) : (
          <p>
            This link is missing information. <Link href="/sign-in">Sign in with a code</Link>{' '}
            instead.
          </p>
        )}
      </Page>
    </>
  );
}
