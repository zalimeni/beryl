import type { ReactNode } from 'react';
import { AppShell } from '../../components/app-shell';
import { FillTimeZone } from '../../components/fill-time-zone';
import { ImportRunnerProvider } from '../../components/import-runner';
import { KeepScroll } from '../../components/keep-scroll';
import { RefreshOnReturn } from '../../components/refresh-on-return';

/**
 * The layout for every signed-in page. It renders the app bar and tab bar
 * once, so they persist across navigation. Pages draw only their own heading
 * and body. Sign-in, confirm, callback, and no-access sit outside this group,
 * because they have no tabs. It also refreshes the data when the person comes
 * back to the app (see `RefreshOnReturn`), and keeps each tab page's scroll
 * position (see `KeepScroll`).
 *
 * `title` and `action` are the parallel routes in `@title` and `@action`.
 * They fill the app bar with the current page's title and its one primary
 * action.
 */
export default function AppLayout({
  children,
  title,
  action,
}: Readonly<{ children: ReactNode; title: ReactNode; action: ReactNode }>) {
  return (
    <>
      <AppShell title={title} action={action} />
      <RefreshOnReturn />
      <FillTimeZone />
      <KeepScroll />
      {/* Holds a running import, so it carries on when the page changes. */}
      <ImportRunnerProvider>{children}</ImportRunnerProvider>
    </>
  );
}
