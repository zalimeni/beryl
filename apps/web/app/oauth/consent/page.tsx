import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppBar } from '../../../components/app-bar';
import { SignOutButton } from '../../../components/sign-out-button';
import { LogoBadge } from '../../../components/ui/logo';
import { Page } from '../../../components/ui/page';
import {
  allowedRedirect,
  clientDisplayName,
  clientRows,
  consentSignInPath,
  decideConsentAccess,
  describeScopes,
  readConsentQuery,
  redirectHost,
} from '../../../lib/auth/consent';
import { getViewer } from '../../../lib/auth/session';
import { createClient } from '../../../lib/supabase/server';
import { ConsentForm } from './consent-form';

export const metadata: Metadata = {
  title: 'Connect an app · Beryl',
  // The URL holds the authorization id. Do not send it on to another site.
  referrer: 'no-referrer',
};

/**
 * The consent page for Supabase Auth's OAuth 2.1 server. Supabase sends the
 * browser here with `?authorization_id=<id>` after it has checked the
 * client and its redirect URI. See docs/connector.md.
 *
 * Membership is checked before asking Supabase anything: if the person
 * approved this app before, Supabase answers the details call with a
 * redirect that already carries a code.
 */
export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const authorizationId = readConsentQuery(await searchParams);
  if (authorizationId === null) {
    return (
      <Refusal
        title="Request not valid"
        text="This sign-in link is not valid. Start again from the app."
      />
    );
  }

  const access = decideConsentAccess(await getViewer());
  if (access.kind === 'sign-in') {
    redirect(consentSignInPath(authorizationId));
  }
  if (access.kind === 'refuse') {
    return (
      <Refusal
        title="No access"
        text="Only household members can connect an app to Beryl. Nothing was shared."
        signOut
      />
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) {
    console.error('oauth consent: details failed', { code: error?.code, status: error?.status });
    return <Refusal title="Request expired" text={EXPIRED} />;
  }

  if (!('authorization_id' in data)) {
    // Approved before: Supabase has issued a code already. Send it only to
    // an allowed callback.
    const target = allowedRedirect(data.redirect_url);
    if (target === null) {
      console.error('oauth consent: earlier approval redirect refused');
      return <Refusal title="App not allowed" text={NOT_ALLOWED} />;
    }
    redirect(target.href);
  }

  if (data.user.id !== access.userId || data.authorization_id !== authorizationId) {
    console.error('oauth consent: request does not belong to this user');
    return <Refusal title="Request expired" text={EXPIRED} />;
  }
  const host = redirectHost(data.redirect_uri);
  if (host === null) {
    return <Refusal title="App not allowed" text={NOT_ALLOWED} />;
  }
  const scopes = describeScopes(data.scope);

  return (
    <>
      <AppBar showName />
      <Page title="Connect an app" lead={<LogoBadge />}>
        <p>
          <strong>
            <bdi>{clientDisplayName(data.client.name)}</bdi>
          </strong>{' '}
          wants to use Beryl as you. It can do what your role in Beryl allows.
        </p>
        <dl className="stack">
          {clientRows(data.client, host).map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>
                <bdi>{row.value}</bdi>
              </dd>
            </div>
          ))}
          <div>
            <dt>Signed in as</dt>
            <dd>{data.user.email}</dd>
          </div>
        </dl>
        <p>
          Whoever registered the app chose its name, and Beryl does not check it. The app ID should
          match the Claude client in Supabase, and the address should be claude.ai.
        </p>
        <h2>It asks to</h2>
        {scopes.length > 0 ? (
          <ul>
            {scopes.map((line) => (
              <li key={line.scope}>{line.label}</li>
            ))}
          </ul>
        ) : (
          <p>No extra access.</p>
        )}
        <p>Approve only if you started this from the app yourself, just now.</p>
        <ConsentForm authorizationId={authorizationId} />
      </Page>
    </>
  );
}

const EXPIRED = 'This sign-in request is not valid or has expired. Start again from the app.';
const NOT_ALLOWED =
  'Beryl only connects to Claude. This app asked to send you somewhere else, so nothing was shared.';

function Refusal({
  title,
  text,
  signOut = false,
}: {
  title: string;
  text: string;
  signOut?: boolean;
}) {
  return (
    <>
      <AppBar showName />
      <Page title={title} lead={<LogoBadge />}>
        <p role="alert">{text}</p>
        {signOut ? (
          <div className="form-actions">
            <SignOutButton />
          </div>
        ) : null}
      </Page>
    </>
  );
}
