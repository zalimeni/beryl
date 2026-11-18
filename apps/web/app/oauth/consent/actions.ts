'use server';

import { redirect } from 'next/navigation';
import {
  decideConsentAccess,
  consentSignInPath,
  decisionRedirect,
  parseAuthorizationId,
  parseDecision,
  redirectHost,
} from '../../../lib/auth/consent';
import { getViewer } from '../../../lib/auth/session';
import { failure, type FormState } from '../../../lib/forms';
import { createClient } from '../../../lib/supabase/server';

// Server actions are public POST endpoints. Next.js refuses an action whose
// Origin header does not match the host, which blocks cross-site posts, and
// the session cookie is SameSite=Lax. Everything in the form is untrusted,
// so each step is checked again here, whatever the page showed.
//
// Never log the authorization id, the redirect URL (it carries the code), or
// any token. Log only Supabase's error code and status.

const NOT_VALID = 'This sign-in request is not valid or has expired. Start again from the app.';
const REFUSED = 'Beryl cannot send you back to this app. Nothing was shared.';

/** Approve or deny a connector's sign-in request, then return to the app. */
export async function decideConsent(_prev: FormState, formData: FormData): Promise<FormState> {
  const authorizationId = parseAuthorizationId(formData.get('authorization_id'));
  const decision = parseDecision(formData.get('decision'));
  if (authorizationId === null || decision === null) {
    return failure(NOT_VALID);
  }

  const access = decideConsentAccess(await getViewer());
  if (access.kind === 'sign-in') {
    redirect(consentSignInPath(authorizationId));
  }
  if (access.kind === 'refuse') {
    return failure('Only household members can connect an app to Beryl.');
  }

  const supabase = await createClient();
  const details = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (details.error || !details.data) {
    console.error('oauth consent: details failed', {
      code: details.error?.code,
      status: details.error?.status,
    });
    return failure(NOT_VALID);
  }
  if (!('authorization_id' in details.data)) {
    // Already answered, for example in another tab.
    return failure('This request is already answered. Start again from the app if you need to.');
  }
  const request = details.data;
  if (request.user.id !== access.userId || request.authorization_id !== authorizationId) {
    console.error('oauth consent: request does not belong to this user');
    return failure(NOT_VALID);
  }

  // Check the callback before approving, so no code is issued for an app
  // we would not send it to.
  if (decision === 'approve' && redirectHost(request.redirect_uri) === null) {
    console.error('oauth consent: approve refused, callback not allowed');
    return failure(REFUSED);
  }

  const result =
    decision === 'approve'
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, {
          skipBrowserRedirect: true,
        })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, {
          skipBrowserRedirect: true,
        });
  if (result.error || !result.data) {
    console.error(`oauth consent: ${decision} failed`, {
      code: result.error?.code,
      status: result.error?.status,
    });
    return failure(NOT_VALID);
  }

  const target = decisionRedirect(result.data.redirect_url, request.redirect_uri);
  if (target === null) {
    console.error(`oauth consent: ${decision} redirect refused`);
    return failure(REFUSED);
  }
  redirect(target);
}
