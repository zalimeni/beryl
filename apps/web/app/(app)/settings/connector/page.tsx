import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { requireSignedIn } from '../../../../lib/auth/session';
import { getServerEnv } from '../../../../lib/env/server';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Connect Claude · Beryl' };

// How to connect Claude to Beryl. It reads nothing from the database. The
// address comes from the environment, so no project address is in the repo.
export default async function ConnectorHelpPage() {
  await requireSignedIn();
  const endpoint = `${getServerEnv().NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/mcp`;

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <p>
        The Beryl connector lets Claude read your recipes and the To fix list, and save fixes once
        you say OK. It uses your own Claude account. Beryl makes no AI calls itself.
      </p>
      <ol>
        <li>In Claude, open Settings, then Connectors, and add a custom connector.</li>
        <li>
          Name it Beryl and enter this address: <code>{endpoint}</code>
        </li>
        <li>
          Under advanced settings, choose to use your own OAuth client. Enter the client ID and
          client secret that the person who set up Beryl holds.
        </li>
        <li>Press Connect, sign in to Beryl, and approve.</li>
      </ol>
      <p className="hint">
        Beryl shows Connected once Claude has used the connector. It records only the time of the
        last use.
      </p>
    </Page>
  );
}
