import type { ReactNode } from 'react';
import { AppShell } from '../../components/app-shell';
import { RefreshOnReturn } from '../../components/refresh-on-return';

/**
 * The layout for every signed-in page. It renders the header and tab bar
 * once, so they persist across navigation. Pages draw only their own band
 * and body. Sign-in, confirm, callback, and no-access sit outside this
 * group, because they have no tabs. It also refreshes the data when the person
 * comes back to the app (see `RefreshOnReturn`).
 */
export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <AppShell />
      <RefreshOnReturn />
      {children}
    </>
  );
}
