import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { getViewer } from '../lib/auth/session';
import { tabsForRole } from '../lib/nav/tabs';
import { canManageRecipes } from '../lib/recipes/access';
import { AppBar } from './app-bar';
import { AttentionBadge } from './attention-badge';
import { BasketBadge } from './basket-badge';
import { FeedbackButton } from './feedback-button';
import { MainNav, type TabBadges } from './main-nav';

/**
 * The app shell: the app bar and the main navigation. The `(app)` layout
 * renders it once, so it persists while the page inside changes. It is not a
 * security check. Layouts do not run again when a person moves between pages,
 * so every page still checks its own role.
 *
 * The bar itself needs no data, so it draws at once. The navigation sits
 * behind `Suspense`, so the first flush of a full page load is not held up by
 * the member lookup. `getViewer` is cached per request, so the page shares
 * this lookup instead of repeating it. `title` and `action` are the slots for
 * the page title and the page's one primary action.
 */
export function AppShell({ title, action }: { title?: ReactNode; action?: ReactNode }) {
  return (
    <>
      <AppBar
        title={title}
        nav={
          <Suspense fallback={<div className="main-nav" aria-hidden="true" />}>
            <ShellNav />
          </Suspense>
        }
        action={action}
      />
      <Suspense fallback={null}>
        <ShellFeedback />
      </Suspense>
    </>
  );
}

/**
 * The floating feedback button (#339), for members only. A signed-in visitor
 * who is not a member cannot send feedback, so they get no button.
 */
async function ShellFeedback() {
  const viewer = await getViewer();
  return viewer.kind === 'member' ? <FeedbackButton /> : null;
}

/**
 * The tab bar on a phone and the links in the bar on a wide screen. The tabs
 * shown are a convenience only: the pages and row-level security decide who
 * may see what. A signed-in visitor who is not a member has no tabs.
 *
 * The To fix count sits on the Recipes tab, where the list now lives, and
 * the basket count (#390) sits on the Groceries tab. Each loads behind its
 * own `Suspense`, so it never delays the page. If its query fails, the tab
 * shows no count.
 */
async function ShellNav() {
  const viewer = await getViewer();
  // The proxy sends signed-out visitors to sign-in. Draw nothing if one gets here.
  if (viewer.kind !== 'member') return null;

  const badges: TabBadges = {
    groceries: (
      <Suspense fallback={null}>
        <BasketBadge />
      </Suspense>
    ),
    ...(canManageRecipes(viewer.role)
      ? {
          recipes: (
            <Suspense fallback={null}>
              <AttentionBadge />
            </Suspense>
          ),
        }
      : {}),
  };

  return <MainNav items={tabsForRole(viewer.role)} badges={badges} />;
}
