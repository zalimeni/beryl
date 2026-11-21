import type { Metadata } from 'next';
import { LogoBadge } from '../../../../components/ui/logo';
import { Page } from '../../../../components/ui/page';
import { requireSignedIn } from '../../../../lib/auth/session';

export const metadata: Metadata = { title: 'About Beryl · Beryl' };

// Read from this package at build time (see next.config.ts).
const VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '';

export default async function AboutPage() {
  // Any signed-in person may read this. It touches no data.
  await requireSignedIn();

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <LogoBadge size={96} />
      <p>
        <strong>Beryl</strong>
        {VERSION ? ` · Version ${VERSION}` : null}
      </p>
      <p>
        Family meals and the shopping list, kept in one kitchen. The cook&apos;s artwork is the
        owner&apos;s own.
      </p>
    </Page>
  );
}
