import type { ReactNode } from 'react';
import { AppShell } from '../../components/app-shell';

/**
 * The layout for every signed-in page. It renders the header and tab bar
 * once, so they persist across navigation. Pages draw only their own band
 * and body. Sign-in, confirm, callback, and no-access sit outside this
 * group, because they have no tabs.
 */
export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <AppShell />
      {children}
    </>
  );
}
