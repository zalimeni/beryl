import { Suspense } from 'react';
import { getViewer } from '../lib/auth/session';
import { SiteHeader, SiteHeaderFallback } from './site-header';

/**
 * The app shell: the header and tab bar. The `(app)` layout renders it once,
 * so it persists while the page inside changes. It is not a security check.
 * Layouts do not run again when a person moves between pages, so every page
 * still checks its own role.
 *
 * The header sits behind `Suspense`, so the first flush of a full page load
 * is not held up by the member lookup. `getViewer` is cached per request, so
 * the page shares this lookup instead of repeating it.
 */
export function AppShell() {
  return (
    <Suspense fallback={<SiteHeaderFallback />}>
      <ShellHeader />
    </Suspense>
  );
}

async function ShellHeader() {
  const viewer = await getViewer();
  // The proxy sends signed-out visitors to sign-in. Draw nothing if one gets here.
  if (viewer.kind === 'signed-out') return null;
  return <SiteHeader role={viewer.kind === 'member' ? viewer.role : undefined} />;
}
