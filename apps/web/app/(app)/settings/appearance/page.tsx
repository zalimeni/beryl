import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { getAppearance } from '../../../../lib/appearance/server';
import { requireSignedIn } from '../../../../lib/auth/session';
import { AppearanceForm } from './appearance-form';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Appearance · Beryl' };

export default async function AppearancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Any signed-in person may set how this device looks. It touches no data.
  const [, { saved }, appearance] = await Promise.all([
    requireSignedIn(),
    searchParams,
    getAppearance(),
  ]);

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <p>These choices apply to this device only. Other devices keep their own.</p>
      <AppearanceForm initial={appearance} justSaved={saved === '1'} />
    </Page>
  );
}
