import type { ReactNode } from 'react';
import { AppShell } from '../../components/app-shell';
import { RefreshOnReturn } from '../../components/refresh-on-return';

/**
 * The layout for every signed-in page. It renders the app bar and tab bar
 * once, so they persist across navigation. Pages draw only their own heading
 * and body. Sign-in, confirm, callback, and no-access sit outside this group,
 * because they have no tabs. It also refreshes the data when the person comes
 * back to the app (see `RefreshOnReturn`).
 *
 * `action` is the parallel route in `@action`. It fills the top-right slot of
 * the app bar with the current page's one primary action.
 */
export default function AppLayout({
  children,
  action,
}: Readonly<{ children: ReactNode; action: ReactNode }>) {
  return (
    <>
      <AppShell action={action} />
      <RefreshOnReturn />
      {children}
    </>
  );
}
